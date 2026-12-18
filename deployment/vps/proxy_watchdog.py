"""One pass per existing systemd tick. No network dependencies in liveness probes."""
import argparse
import concurrent.futures
import json
import os
from pathlib import Path
import subprocess
import time

OPS = Path(__file__).resolve().parent
STATE = OPS / "proxy-watchdog-state.json"
PROXY = "imenu-stage-proxy"
APP = "imenu-production-app"
SERVICES = (PROXY, APP)
COOLDOWN = 900
FREEZE = 180
MAX_GAP = 90


def run(*args, timeout=3):
    return subprocess.run(args, capture_output=True, text=True, timeout=timeout)


def inspect(name):
    fmt = ('{{.Id}} {{.State.Status}} {{.State.ExitCode}} {{.State.StartedAt}} '
           '{{.State.Pid}} {{.RestartCount}} {{.State.OOMKilled}} '
           '{{with index .State "Health"}}{{.Status}}{{else}}none{{end}} '
           '{{with index .NetworkSettings.Networks "imenu-stage_default"}}{{.IPAddress}}{{end}}')
    result = run("docker", "inspect", "--type=container", "--format", fmt, name)
    if result.returncode:
        raise RuntimeError("inspect failed: " + name)
    cid, status, code, started, pid, restarts, oom, health, *ip = result.stdout.split()
    return dict(id=cid, status=status, code=int(code), started=started, pid=pid,
                restarts=int(restarts), oom=oom == "true", health=health, ip=ip[0] if ip else "")


def events(since, until):
    # Bound replay after downtime. Docker also keeps only a limited event history.
    result = run("docker", "events", "--since", str(max(since, until - 900)),
                 "--until", str(until), "--filter", "type=container",
                 "--filter", "event=oom", "--filter", "event=die", "--filter", "event=stop",
                 "--format", '{{.Actor.ID}} {{.Action}} {{index .Actor.Attributes "exitCode"}}')
    if result.returncode:
        raise RuntimeError("docker events failed")
    records = {}
    for line in result.stdout.splitlines():
        cid, action, *code = line.split()
        if action == "die" and (not code or code[0] == "0"):
            continue
        records.setdefault(cid, set()).add(action)
    return records


def http(*args, pid=None):
    prefix = ["nsenter", "-t", pid, "-n"] if pid else []
    result = run(*prefix, "curl", "-q", "--noproxy", "*", "-ksSI", "--max-time", "3",
                 "-o", "/dev/null", "-w", "%{http_code}", *args, timeout=4)
    # Any HTTP response proves liveness, including a 503. Tool and TLS errors
    # are inconclusive. Only refusal or a timeout without headers counts.
    if result.returncode in (7, 28) and result.stdout == "000":
        return 0
    if result.returncode or not result.stdout.isdigit() or int(result.stdout) < 100:
        return None
    return int(result.stdout)


def probe(name, info, inside=False):
    if info["status"] != "running" or not info["ip"] or info["pid"] == "0":
        return None
    pid = info["pid"] if inside else None
    ip = "127.0.0.1" if inside else info["ip"]
    if name == PROXY:
        if inside:
            # Caddy responds 404 itself on this listener, without an upstream.
            return http("-H", "Host: api.stage.invalid", "http://127.0.0.1:8080/", pid=pid)
        return http("--resolve", f"imenuapp.com.br:443:{ip}", "https://imenuapp.com.br/")
    return http("-H", "Host: www.imenuapp.com.br", f"http://{ip}:3000/icons/favicon.ico", pid=pid)


def frontend():
    return http("--resolve", "www.imenuapp.com.br:443:127.0.0.1",
                "https://www.imenuapp.com.br/icons/favicon.ico")


def parallel(items, function):
    with concurrent.futures.ThreadPoolExecutor(max_workers=len(items)) as pool:
        return dict(zip(items, pool.map(function, items)))


def sample(name):
    try:
        info = inspect(name)
        return info, probe(name, info)
    except (OSError, RuntimeError, ValueError, subprocess.TimeoutExpired) as error:
        print(name, "probe unavailable", type(error).__name__)
        return None, None


def report(state, name, reason):
    message = f"{name}: {reason}"
    print(message, flush=True)
    state.setdefault("pending", {})[message] = True


def evaluate(state, name, info, result, records, now):
    old = state.get(name, {})
    if info is None:
        old.pop("since", None)
        return None
    same = old.get("id") == info["id"]
    continuous = (same and old["started"] == info["started"]
                  and 0 < now - old["at"] <= MAX_GAP)
    current = state[name] = dict(id=info["id"], started=info["started"], at=now,
                                 restarts=info["restarts"], last=old.get("last", 0))
    abnormal = info["status"] == "exited" and info["code"] != 0
    delta = info["restarts"] - old["restarts"] if same else 0
    if "oom" in records or (info["oom"] and not (same and old.get("oom"))):
        report(state, name, "Docker OOM kill")
    elif delta > 0:
        report(state, name, f"Docker auto-restarts +{delta}")
    elif ("die" in records and "stop" not in records and not old.get("action")) or (
            abnormal and not (same and old.get("abnormal")) and "stop" not in records):
        report(state, name, "unexpected exit")
    current.update(oom=info["oom"], abnormal=abnormal)
    if abnormal and name == PROXY and "stop" not in records and not (same and old.get("stopped")):
        return "start"
    if abnormal and ("stop" in records or (same and old.get("stopped"))):
        current["stopped"] = True
    if result == 0 and info["status"] == "running":
        current["since"] = old.get("since", now) if continuous else now
        current["warned"] = continuous and "since" in old and old.get("warned", False)
        if continuous and "since" in old and "confirmed_since" in old:
            current["confirmed_since"] = old["confirmed_since"]
        return "restart"
    return None


def confirmed(name, info):
    if name == APP and info["health"] != "unhealthy":
        return False
    checks = parallel(("inside", "frontend"),
                      lambda key: frontend() if key == "frontend" else probe(name, info, inside=True))
    return checks["inside"] == 0 and checks["frontend"] in (
        (0,) if name == PROXY else (0, 502, 503, 504))


def save(state):
    tmp = STATE.with_suffix(".tmp")
    tmp.write_text(json.dumps(state))
    os.replace(tmp, STATE)


def tick(state, now, check=False):
    since = state.get("cursor", now - 60)
    try:
        records = events(since, now)
        state["cursor"] = now
    except (OSError, RuntimeError, subprocess.TimeoutExpired):
        print("Docker events unavailable")
        records = {}
        state["cursor"] = since
    samples = parallel(SERVICES, sample)
    if check:
        for name, (info, code) in samples.items():
            print(name, "direct", code, "inside", probe(name, info, True) if info else None)
        print("frontend", frontend())
        return

    actions = {}
    for name, (info, code) in samples.items():
        history = records.get(info["id"], set()) if info else set()
        actions[name] = evaluate(state, name, info, code, history, now)
    for name, action in actions.items():
        info = samples[name][0]
        if not action:
            continue
        current = state[name]
        if action == "restart":
            other = APP if name == PROXY else PROXY
            if not samples[other][1] or not confirmed(name, info):
                current.pop("confirmed_since", None)
                if now - current["since"] >= FREEZE and not current.get("warned"):
                    report(state, name, "direct probe failed for 3 min; restart withheld")
                    current["warned"] = True
                continue
            # Require independent evidence throughout the full window.
            if now - current.setdefault("confirmed_since", now) < FREEZE:
                continue
        if now - current["last"] < COOLDOWN:
            continue
        # Recheck identity and lifecycle, then target the exact container ID.
        if (action == "restart" and probe(name, info) != 0) or inspect(name) != info:
            current.pop("since", None)
            continue
        current.update(last=now, action=action)
        current.pop("since", None)
        report(state, name, "watchdog " + action + (" after 3 min unresponsive" if action == "restart" else " after abnormal exit"))
        save(state)  # reserve cooldown and queue notification before touching Docker
        try:
            args = ["restart", "--time", "5"] if action == "restart" else ["start"]
            if run("docker", *args, info["id"], timeout=9).returncode:
                report(state, name, "recovery failed")
        except (OSError, subprocess.TimeoutExpired):
            report(state, name, "recovery outcome unknown")
    save(state)


def deliver(state):
    if not state.get("pending"):
        return
    from operational_alerts import notify
    try:
        sent = notify(OPS.parent, "TRIGGER ALARM · iMenu: watchdog",
                      "\n".join(state["pending"]), source="vps-monitor")
        if sent is not False:  # older deployed helper returns None on success
            state.pop("pending")
            save(state)
    except (OSError, RuntimeError, ValueError) as error:
        print("watchdog alert queued", type(error).__name__)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--check", action="store_true")
    check = parser.parse_args().check
    import fcntl
    started = time.monotonic()
    os.umask(0o077)
    state = json.loads(STATE.read_text()) if STATE.exists() else {}
    with (OPS / "application-build.lock").open("r") as lock:
        try:
            fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            if not check:
                for name in SERVICES:
                    state.get(name, {}).pop("since", None)
                save(state)
            return
        tick(state, int(time.time()), check)
    # Keep slow notification delivery out of the deployment lock and the
    # recovery tick's 30s systemd budget. Retry once traffic can flow again.
    if not check and time.monotonic() - started < 16:
        deliver(state)


if __name__ == "__main__":
    main()
