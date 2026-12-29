#!/usr/bin/env python3
import datetime, json, pathlib, shutil, subprocess, urllib.request


def read_memory_counters(path, fields):
    try:
        rows = (line.split() for line in path.read_text().splitlines())
        return {key: int(value) for key, value in rows if key in fields}
    except (OSError, ValueError):
        return None


root = pathlib.Path("/opt/imenu-migration")
alerts = []
ps = subprocess.run(["docker", "ps", "-a", "--format", "{{.Names}}|{{.Status}}"], capture_output=True, text=True, check=True)
required = ["imenu-stage-app", "supabase-db", "supabase-auth", "supabase-envoy",
            "supabase-storage", "supabase-rest", "imenu-stage-proxy", "realtime-dev.supabase-realtime", "supabase-edge-functions",
            "imenu-kinghost-waha", "imenu-stage-mcp-gateway"]
if (root/"ops/PRODUCTION_JOBS_ENABLED").exists(): required.append("imenu-production-app")
states = dict(line.split("|", 1) for line in ps.stdout.splitlines())
for name in required:
    if not states.get(name, "").startswith("Up") or "(unhealthy)" in states.get(name, ""):
        alerts.append("container:" + name)
app_container="imenu-production-app" if (root/"ops/PRODUCTION_JOBS_ENABLED").exists() else "imenu-stage-app"
info=json.loads(subprocess.check_output(["docker","inspect",app_container],text=True))[0]
ip=info["NetworkSettings"]["Networks"]["imenu-stage_default"]["IPAddress"]
try:
    with urllib.request.urlopen("http://"+ip+":3000/api/health", timeout=20) as response:
        if response.status != 200: alerts.append("application-health")
except Exception: alerts.append("application-health")
retention = subprocess.run(["systemctl", "show", "imenu-docker-retention.service", "-p", "Result", "--value"], capture_output=True, text=True)
if retention.returncode != 0 or retention.stdout.strip() != "success":
    alerts.append("docker-retention-failed")
timer = subprocess.run(["systemctl", "is-active", "--quiet", "imenu-docker-retention.timer"])
if timer.returncode != 0: alerts.append("docker-retention-timer-inactive")
if subprocess.run(["systemctl", "is-active", "--quiet", "imenu-io-forensics.service"]).returncode != 0:
    alerts.append("io-forensics-inactive")
disk=shutil.disk_usage(root)
if disk.used/(disk.used+disk.free) >= .80: alerts.append("disk-over-80-percent")
if disk.used/(disk.used+disk.free) >= .90: alerts.append("disk-over-90-percent")
memory=dict(line.split(":",1) for line in pathlib.Path("/proc/meminfo").read_text().splitlines())
memory_used=1-int(memory["MemAvailable"].split()[0])/int(memory["MemTotal"].split()[0])
if memory_used >= .80: alerts.append("memory-over-80-percent")
if memory_used >= .90: alerts.append("memory-over-90-percent")
try:
    previous=json.loads((root/"ops/health.json").read_text())
except Exception:
    previous={}
previous_alerts = set(previous.get("alerts") or ())

# Read the actual cgroup charge, including kernel and socket memory, not host RAM.
container_memory = {}
try:
    running = [name for name, status in states.items() if status.startswith("Up")]
    if running:
        limits = subprocess.check_output(["docker", "inspect", "--format", "{{.Name}}|{{.State.Pid}}|{{.HostConfig.Memory}}", *running], text=True, timeout=5)
        for line in limits.splitlines():
            name, pid, limit = line.split("|")
            name = name.lstrip("/")
            limit_bytes = int(limit)
            if limit_bytes <= 0 or int(pid) <= 0: continue
            try:
                cg = next(line[3:] for line in pathlib.Path(f"/proc/{pid}/cgroup").read_text().splitlines() if line.startswith("0::"))
                cgroup_path = pathlib.Path("/sys/fs/cgroup") / cg.lstrip("/")
                current = int((cgroup_path / "memory.current").read_text())
            except (OSError, ValueError, StopIteration):
                continue  # Container may have exited since the Docker snapshot.
            percent = current / limit_bytes * 100
            container_memory[name] = round(percent, 1)
            threshold_keys = {level: f"container-memory-over-{level}-percent:{name}" for level in (80, 90)}
            active = {level for level in threshold_keys if percent >= level}
            was_active = {level for level, key in threshold_keys.items() if key in previous_alerts}
            alerts.extend(key for level, key in threshold_keys.items() if level in active)
            if active != was_active:
                print(json.dumps({
                    "event": "container_memory_threshold_transition",
                    "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
                    "container": name,
                    "entered_percent": sorted(active - was_active),
                    "recovered_percent": sorted(was_active - active),
                    "current_bytes": current,
                    "limit_bytes": limit_bytes,
                    "memory_stat_bytes": read_memory_counters(
                        cgroup_path / "memory.stat", ("anon", "file", "inactive_file", "kernel")),
                    "memory_events": read_memory_counters(
                        cgroup_path / "memory.events", ("max", "oom", "oom_kill", "oom_group_kill")),
                }), flush=True)
except (OSError, ValueError, subprocess.SubprocessError):
    alerts.append("container-memory-monitor-unavailable")
latest=root/"backups/latest-encrypted"
if not latest.exists(): alerts.append("no-encrypted-backup")
elif not pathlib.Path(latest.read_text().strip()).exists(): alerts.append("backup-file-missing")
elif datetime.datetime.now().timestamp()-pathlib.Path(latest.read_text().strip()).stat().st_mtime>36*3600:
    alerts.append("backup-older-than-36-hours")
# Resource samples reuse the existing five-minute heartbeat.
cpu_ticks=[int(value) for value in pathlib.Path("/proc/stat").read_text().splitlines()[0].split()[1:9]]
cpu_total=sum(cpu_ticks);cpu_idle=cpu_ticks[3]+cpu_ticks[4]
previous_cpu=previous.get("cpu_ticks",{})
delta=cpu_total-previous_cpu.get("total",cpu_total)
idle_delta=cpu_idle-previous_cpu.get("idle",cpu_idle)
cpu_raw=100*(1-idle_delta/delta) if delta>0 and 0<=idle_delta<=delta else None
cpu_percent=round(cpu_raw,1) if cpu_raw is not None else None
sampled_at=datetime.datetime.now(datetime.timezone.utc).timestamp()
elapsed=sampled_at-previous.get("resource_sampled_at",sampled_at)
swap_total=int(memory["SwapTotal"].split()[0])
swap_percent=100*(1-int(memory["SwapFree"].split()[0])/swap_total) if swap_total else None
# Swap occupancy alone is not pressure: idle pages can remain swapped indefinitely.
memory_pressure=memory_used>=.80
try:
    psi=pathlib.Path("/proc/pressure/memory").read_text().splitlines()[0].split()
    memory_pressure=memory_pressure or float(next(v.split("=")[1] for v in psi if v.startswith("avg300=")))>=1.0
except (OSError, ValueError, StopIteration, IndexError):
    pass
resource_durations={}

# Optional operational checks extend the existing heartbeat without disrupting host checks.
try:
    from operational_alerts import inspect, sustained_resource_alerts
    resource_keys, resource_durations = sustained_resource_alerts(cpu_raw, swap_percent, memory_pressure, elapsed, previous.get("resource_pressure_seconds", {}))
    alerts.extend(resource_keys)
    operations = inspect(root, alerts)
except Exception as error:
    print("OPERATIONAL_MONITOR_FAILED", type(error).__name__)
    operations = {"ok": False, "error": type(error).__name__}

result={"cpu_ticks":{"total":cpu_total,"idle":cpu_idle},"cpu_used_percent":cpu_percent,"swap_used_percent":round(swap_percent,1) if swap_percent is not None else None,"resource_sampled_at":sampled_at,"resource_pressure_seconds":resource_durations,"checked_at":datetime.datetime.now(datetime.timezone.utc).isoformat(),"ok":not alerts,
        "alerts":alerts,"disk_used_percent":round(disk.used/(disk.used+disk.free)*100,1),
        "memory_used_percent":round(memory_used*100,1),"containers":states,"container_memory_percent":container_memory,"operations":operations}
p=root/"ops/health.json"; temp=p.with_suffix(".tmp");temp.write_text(json.dumps(result));temp.replace(p)
print(json.dumps({k:result[k] for k in ["checked_at","ok","alerts","disk_used_percent","memory_used_percent"]}))

try:
    payload=json.dumps(result).replace("'","''")
    statement="INSERT INTO imenu_ops.health(id,reported_at,data) VALUES(true,now(),'"+payload+"'::jsonb) ON CONFLICT(id) DO UPDATE SET reported_at=excluded.reported_at,data=excluded.data;"
    statement += "INSERT INTO public.dev_health_history(reported_at,cpu_percent,memory_percent,disk_percent) VALUES('"+result["checked_at"]+"',"+(str(cpu_percent) if cpu_percent is not None else "NULL")+","+str(result["memory_used_percent"])+","+str(result["disk_used_percent"])+") ON CONFLICT DO NOTHING;"
    # Indexed retention runs once daily, on the existing heartbeat.
    if previous.get("checked_at", "")[:10] != result["checked_at"][:10]:
        statement += "DELETE FROM public.dev_health_history WHERE reported_at<now()-interval '30 days';DELETE FROM public.dev_alerts WHERE created_at<now()-interval '90 days';"
    subprocess.run(["docker","exec","-i","supabase-db","psql","-U","supabase_admin","-d","postgres","-Xq","-v","ON_ERROR_STOP=1"],input=statement,text=True,capture_output=True,check=True,timeout=20)
except Exception as error:
    print("MONITOR_HEARTBEAT_PUBLISH_FAILED",type(error).__name__)
