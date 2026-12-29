#!/usr/bin/env python3
"""Monitor production Supabase signup email delivery through Resend."""

import datetime as dt
import hashlib
import json
import os
import pathlib
import smtplib
import ssl
import subprocess
import time
import urllib.error
import urllib.parse
import urllib.request

ROOT = pathlib.Path("/opt/imenu-migration")
STATE_FILE = "email-alert-state.json"
SUBJECT = "Confirme seu cadastro no iMenu"
RESEND_API = "https://api.resend.com"
AUTH_API = "https://api.imenuapp.com.br/auth/v1/resend"
DELIVERY_GRACE = 120
RECENT = 15 * 60
RETENTION = 24 * 60 * 60
CLOCK_SKEW = 30
DELIVERED = {"delivered", "opened", "clicked", "complained"}
TERMINAL_FAILURES = {
    "bounced": ("bounce", "E-mail devolvido (bounce) pelo destinatário."),
    "suppressed": ("suppressed", "Envio bloqueado pelo Resend (supressão)."),
}
AGGREGATE_ONLY = ("bounce:", "suppressed:", "recovered:bounce:", "recovered:suppressed:")


def timestamp(value):
    return dt.datetime.fromisoformat(value.replace("Z", "+00:00")).timestamp()


def iso(value):
    return dt.datetime.fromtimestamp(value, dt.timezone.utc).isoformat()


def recipient_key(email):
    return hashlib.sha256(email.lower().encode()).hexdigest()


def read_state(path):
    if path.exists():
        # Fail closed on a corrupt state: forgetting a retry could send a second code.
        state = json.loads(path.read_text())
        if not isinstance(state, dict):
            raise ValueError("Invalid email monitor state")
    else:
        state = {}
    for name in ("alerts", "conditions", "retries", "active", "checks"):
        state.setdefault(name, {})
    return state


def save_state(path, state):
    temporary = path.with_suffix(".tmp")
    with os.fdopen(os.open(temporary, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), "w") as output:
        os.chmod(temporary, 0o600)
        json.dump(state, output, ensure_ascii=False)
        output.flush()
        os.fsync(output.fileno())
    os.replace(temporary, path)


def container_env(container):
    output = subprocess.check_output(
        ["docker", "inspect", "--format", "{{json .Config.Env}}", container],
        text=True, timeout=5,
    )
    return dict(value.split("=", 1) for value in json.loads(output) if "=" in value)


class ProviderError(Exception):
    def __init__(self, status=None):
        super().__init__(f"HTTP {status}" if status else "Conexão indisponível")
        self.status = status


def request_json(url, headers, payload=None, timeout=8):
    body = json.dumps(payload).encode() if payload is not None else None
    request = urllib.request.Request(url, data=body, headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=timeout) as response:
            result = response.read()
            return {} if not result and payload is not None else json.loads(result)
    except urllib.error.HTTPError as error:
        raise ProviderError(error.code) from None
    except (OSError, ValueError):
        raise ProviderError() from None


def resend_get(key, path):
    return request_json(RESEND_API + path, {
        "Authorization": "Bearer " + key,
        "User-Agent": "iMenu-Email-Monitor/1.0",
    })


def read_confirmation_emails(key, now):
    rows = []
    path = "/emails?limit=100"
    for _ in range(10):
        page = resend_get(key, path)
        data = page.get("data")
        if not isinstance(data, list) or type(page.get("has_more")) is not bool:
            raise ProviderError()
        reached_cutoff = False
        for row in data:
            created = timestamp(row["created_at"])
            if created < now - RETENTION:
                reached_cutoff = True
                continue
            if row.get("subject") != SUBJECT:
                continue
            for email in row["to"]:
                rows.append({
                    "id": row["id"], "email": email.strip().lower(),
                    "at": created, "status": row.get("last_event") or "unknown",
                })
        if reached_cutoff or not page["has_more"]:
            return rows
        if not data:
            raise ProviderError()
        path = "/emails?limit=100&after=" + urllib.parse.quote(data[-1]["id"], safe="")
    # An incomplete listing cannot prove a confirmation email was missing.
    raise ProviderError()


def read_confirmation_requests():
    # The users table is small. Do not scan the unindexed auth audit log every minute.
    # confirmation_sent_at is the authoritative time of the latest requested code.
    statement = """
        SELECT COALESCE(json_agg(json_build_object(
            'id', id, 'email', lower(email), 'requested_at', confirmation_sent_at,
            'confirmed', email_confirmed_at IS NOT NULL
        )), '[]'::json)::text
        FROM auth.users
        WHERE confirmation_sent_at >= now() - interval '24 hours'
          AND email IS NOT NULL
    """
    output = subprocess.check_output(
        ["docker", "exec", "-e", "PGOPTIONS=-c statement_timeout=2500",
         "supabase-db", "psql", "-U", "supabase_admin", "-d", "postgres",
         "-XAt", "-v", "ON_ERROR_STOP=1", "-c", statement],
        text=True, timeout=8,
    )
    return {row["email"]: {**row, "at": timestamp(row["requested_at"])}
            for row in json.loads(output)}


def retry_confirmation(email):
    env = container_env("imenu-production-app")
    key = env.get("SUPABASE_ANON_KEY") or env.get("NEXT_PUBLIC_SUPABASE_ANON_KEY")
    if not key:
        raise ProviderError()
    redirect = urllib.parse.urlencode({"redirect_to": "https://www.imenuapp.com.br/restaurante/confirmar-email"})
    request_json(AUTH_API + "?" + redirect, {
        "apikey": key, "Authorization": "Bearer " + key,
        "Content-Type": "application/json",
        "User-Agent": "iMenu-Email-Monitor/1.0",
    }, {"type": "signup", "email": email})


def smtp_check(env):
    host = env.get("GOTRUE_SMTP_HOST")
    username = env.get("GOTRUE_SMTP_USER")
    password = env.get("GOTRUE_SMTP_PASS")
    if host != "smtp.resend.com" or not username or not password:
        raise smtplib.SMTPAuthenticationError(535, b"SMTP configuration missing")
    port = int(env.get("GOTRUE_SMTP_PORT", "587"))
    context = ssl.create_default_context()
    if port == 465:
        with smtplib.SMTP_SSL(host, port, timeout=5, context=context) as smtp:
            smtp.login(username, password)
    else:
        with smtplib.SMTP(host, port, timeout=5) as smtp:
            smtp.starttls(context=context)
            smtp.login(username, password)


def auth_send_errors():
    """Capture transport failures before Auth can persist confirmation_sent_at."""
    result = subprocess.run(
        ["docker", "logs", "--since", "2m", "--tail", "6000", "supabase-auth"],
        text=True, capture_output=True, check=True, timeout=5,
    )
    for line in (result.stdout + "\n" + result.stderr).splitlines():
        try:
            event = json.loads(line[line.index("{"):])
        except (ValueError, TypeError):
            continue
        detail = (str(event.get("msg", "")) + " " + str(event.get("error", ""))).lower()
        if (event.get("path") not in ("/signup", "/resend")
                or event.get("level") not in ("error", "warning", "warn")
                or not any(word in detail for word in ("smtp", "error sending", "failed to send", "mailer"))):
            continue
        identifier = event.get("request_id") or event.get("time")
        if identifier:
            yield identifier, event.get("time"), (
                "535" in detail or "smtp authentication" in detail
                or ("smtp" in detail and "authentication failed" in detail)
            )


def queue_alert(state, key, now, title, message, recipient=None, status=None):
    if key in state["alerts"]:
        return
    state["alerts"][key] = {
        "at": now, "title": title, "message": message, "status": status,
        "recipient": recipient_key(recipient) if recipient else None,
        # Individual bounces and suppressions are recorded for the volume alarm.
        "notified": key.startswith(AGGREGATE_ONLY),
    }


def condition(state, name, level, now, title, message, status=None):
    """Deduplicate an active condition, escalating once and reporting recovery."""
    previous = state["conditions"].get(name)
    if level:
        if not previous or level > previous["level"]:
            key = f"{name}:{now}:{level}"
            state["conditions"][name] = {"level": level, "key": key}
            queue_alert(state, key, now, title, message, status=status)
    elif previous:
        state["conditions"].pop(name)
        queue_alert(state, "recovered:" + previous["key"], now,
                    "iMenu: recovered · E-mail", message)


def record_check(state, name, success):
    state["checks"][name] = 0 if success else state["checks"].get(name, 0) + 1
    return state["checks"][name]


def delivery_issue(state, key, now, email, at, reason, alarm=False):
    title = ("TRIGGER ALARM · " if alarm else "") + "iMenu: falha no e-mail de confirmação"
    queue_alert(state, key, now, title, f"{email}\n{iso(at)}\n{reason}", recipient=email)
    state["active"][recipient_key(email)] = {"key": key, "at": now}


def recovered_delivery(state, email, now):
    previous = state["active"].pop(recipient_key(email), None)
    if previous:
        queue_alert(state, "recovered:" + previous["key"], now,
                    "iMenu: recovered · E-mail",
                    f"Entrega de confirmação restabelecida para {email}.")


def assess_retry_outcome(state, email, saved_retry, mail, requested, now):
    retry_mail = (mail and mail["id"] != saved_retry["original"]
                  and mail["at"] >= saved_retry["at"] - CLOCK_SKEW)
    if retry_mail:
        status = mail["status"]
        if status == "failed" or status in TERMINAL_FAILURES:
            reason = f"Resend: {status} após um reenvio."
        elif now - mail["at"] >= DELIVERY_GRACE:
            reason = f"E-mail reenviado ainda não entregue após 2 minutos (Resend: {status})."
        else:
            return
    else:
        latest_request = max(saved_retry["at"], requested or saved_retry["at"])
        if not saved_retry.get("definite_failure") and now - latest_request < DELIVERY_GRACE:
            return
        reason = (f"Reenvio falhou: {saved_retry['error']}" if saved_retry["error"]
                  else "Reenvio não produziu um novo e-mail em 2 minutos.")
    delivery_issue(state, "retry:" + saved_retry["original"], now, email,
                   saved_retry["at"], reason, alarm=True)


def assess_delivery(state, requests, messages, now, retry, persist):
    requests_available = requests is not None
    requests = requests or {}
    latest = {}
    for message in sorted(messages, key=lambda item: item["at"]):
        email = message["email"]
        if email not in latest or message["at"] > latest[email]["at"]:
            latest[email] = message

        # Record terminal failures for the volume alarm, even if a later send succeeds.
        failure = TERMINAL_FAILURES.get(message["status"])
        if not failure:
            continue
        prefix, reason = failure
        issue = prefix + ":" + message["id"]
        previous = state["active"].get(recipient_key(email), {})
        watched = previous.get("key") in ("delayed:" + message["id"], issue)
        if message["at"] >= now - RECENT or watched:
            delivery_issue(state, issue, now, email, message["at"], reason)

    for email in set(requests) | set(latest):
        user = requests.get(email)
        mail = latest.get(email)
        key = recipient_key(email)
        saved_retry = state["retries"].get(key)
        requested = user["at"] if user else None
        matched = mail and (requested is None or mail["at"] >= requested - CLOCK_SKEW)
        # A newer signup request supersedes an older message.
        if (matched and mail["status"] in DELIVERED) or (saved_retry and user and user["confirmed"]):
            state["retries"].pop(key, None)
            recovered_delivery(state, email, now)
            continue
        if saved_retry:
            if requests_available:
                assess_retry_outcome(state, email, saved_retry, mail if matched else None, requested, now)
            continue

        # Allow the most recent request its own grace period.
        recent = mail and mail["at"] >= now - RECENT
        sent_timeout = (mail and mail["status"] == "sent" and user and not user["confirmed"]
                        and now - max(mail["at"], requested) >= DELIVERY_GRACE
                        and (recent or requested >= now - RECENT))
        if user and not user["confirmed"] and not matched and not sent_timeout:
            if requested >= now - RECENT and now - requested >= DELIVERY_GRACE:
                issue = f"missing:{user['id']}:{requested}"
                delivery_issue(state, issue, now, email, requested,
                               "Cadastro solicitou confirmação, mas o Resend não registrou o envio.")
            continue
        if not mail or (not recent and key not in state["active"] and not sent_timeout):
            continue

        status = mail["status"]
        if status == "failed":
            if not requests_available or (user and user["confirmed"]):
                continue
            if not user:
                if recent:
                    delivery_issue(state, "unretryable:" + mail["id"], now, email, mail["at"],
                                   "Resend: failed. Reenvio não pôde ser associado a um cadastro pendente.")
                continue
        elif not sent_timeout:
            if status not in TERMINAL_FAILURES and status != "sent" and now - mail["at"] >= DELIVERY_GRACE:
                delivery_issue(state, "delayed:" + mail["id"], now, email, mail["at"],
                               f"E-mail ainda não entregue após 2 minutos (Resend: {status}).")
            continue

        # Reserve the one retry before calling Auth, including when the response is lost.
        if now - requested < 60:
            continue
        saved_retry = {"at": now, "original": mail["id"], "error": None, "definite_failure": False}
        state["retries"][key] = saved_retry
        persist()
        try:
            retry(email)
        except ProviderError as error:
            saved_retry["error"] = str(error)
            saved_retry["definite_failure"] = error.status is not None
        except (OSError, ValueError, subprocess.SubprocessError):
            saved_retry["error"] = "Não foi possível solicitar outro código."
            saved_retry["definite_failure"] = True
        persist()
        assess_retry_outcome(state, email, saved_retry, None, requested, now)

    affected = {entry["recipient"] for entry in state["alerts"].values()
                if entry["recipient"] and entry["at"] >= now - RECENT}
    condition(state, "multiple", 2 if len(affected) >= 2 else 0, now,
              "TRIGGER ALARM · iMenu: falhas de confirmação de e-mail",
              f"{len(affected)} destinatários afetados nos últimos 15 minutos."
              if len(affected) >= 2 else "Volume de falhas voltou abaixo de 2 destinatários em 15 minutos.")


def assess_usage(state, usage, now):
    email_limits = usage.get("emails")
    if not isinstance(email_limits, dict):
        raise ProviderError()
    for period, label in (("daily", "diário"), ("monthly", "mensal")):
        item = email_limits.get(period)
        if not isinstance(item, dict) or not isinstance(item.get("used"), int) or "limit" not in item:
            raise ProviderError()
        used, limit = item["used"], item["limit"]
        if limit is not None and (not isinstance(limit, int) or limit <= 0):
            raise ProviderError()
        ratio = used / limit if limit else 0
        level = 2 if ratio >= .95 else 1 if ratio >= .80 else 0
        title = ("TRIGGER ALARM · " if level == 2 else "") + "iMenu: limite de e-mails Resend"
        detail = f"Uso {label}: {used}/{limit} ({ratio:.0%})." if limit else f"Uso {label}: {used}, sem limite."
        condition(state, "quota:" + period, level, now, title, detail)


def send_alert(root, entry):
    # Use the same central alert API as operational_alerts.py, with an explicit
    # acknowledgement requirement (older host helpers only check HTTP 200).
    secret = next((line.split("=", 1)[1].strip().strip("\"'")
                   for line in (root / "secrets/app-production.env").read_text().splitlines()
                   if line.startswith("CRON_SECRET=")), None)
    if not secret:
        raise RuntimeError("Missing central alert credential")
    alarm = "TRIGGER ALARM" in entry["title"]
    result = request_json("https://www.imenuapp.com.br/api/notify", {
        "Authorization": "Bearer " + secret, "Content-Type": "application/json",
    }, {"source": "resend", "title": entry["title"], "message": entry["message"],
        "severity": "critical" if alarm else "info" if "recovered" in entry["title"] else "warning",
        "trigger": "alarm" if alarm else "notification", "operation": "E-mail / Resend",
        "httpStatus": entry["status"]}, timeout=12)
    if not isinstance(result, dict) or result.get("success") is not True:
        raise RuntimeError("Central alert was not acknowledged")


def flush_alerts(state, root, persist):
    # Retire any individual bounce notifications queued before this policy change.
    for key, entry in state["alerts"].items():
        if key.startswith(AGGREGATE_ONLY) and not entry["notified"]:
            entry["notified"] = True
            persist()
    pending = [entry for entry in state["alerts"].values() if not entry["notified"]]
    pending.sort(key=lambda entry: ("TRIGGER ALARM" not in entry["title"], entry["at"]))
    for entry in pending[:5]:
        try:
            send_alert(root, entry)
            entry["notified"] = True
            persist()
        except (OSError, RuntimeError, ProviderError):
            print("IMENU_EMAIL_NOTIFICATION_FAILED")


def run(root=ROOT):
    path = root / "ops" / STATE_FILE
    state = read_state(path)
    now = time.time()
    persist = lambda: save_state(path, state)
    smtp_log_error = False
    try:
        for identifier, event_time, authentication in auth_send_errors():
            if authentication:
                smtp_log_error = True
            else:
                queue_alert(state, "auth-send:" + identifier, now,
                            "iMenu: falha no envio de confirmação",
                            f"Supabase Auth registrou uma falha de envio ({event_time or iso(now)}). "
                            f"Identificador da solicitação: {identifier}.")
    except (OSError, subprocess.SubprocessError):
        print("IMENU_EMAIL_AUTH_LOG_CHECK_FAILED")
    env = {}
    try:
        env = container_env("supabase-auth")
        smtp_check(env)
        record_check(state, "smtp", True)
        if smtp_log_error:
            condition(state, "smtp", 2, now, "TRIGGER ALARM · iMenu: autenticação SMTP",
                      "Supabase Auth registrou uma falha de autenticação SMTP Resend.", 535)
        else:
            condition(state, "smtp", 0, now, "", "Autenticação SMTP Resend restabelecida.")
    except smtplib.SMTPAuthenticationError:
        condition(state, "smtp", 2, now, "TRIGGER ALARM · iMenu: autenticação SMTP",
                  "A autenticação SMTP Resend falhou.", 535)
    except (OSError, ValueError, smtplib.SMTPException, subprocess.SubprocessError):
        failures = record_check(state, "smtp", False)
        if failures >= 2:
            condition(state, "smtp", 2, now, "TRIGGER ALARM · iMenu: SMTP indisponível",
                      "Conexão SMTP Resend falhou em duas verificações consecutivas.")

    try:
        if env.get("GOTRUE_SMTP_HOST") != "smtp.resend.com" or not env.get("GOTRUE_SMTP_PASS"):
            raise ProviderError(401)
        key = env["GOTRUE_SMTP_PASS"]
        messages = read_confirmation_emails(key, now)
    except (KeyError, TypeError, ValueError, ProviderError) as error:
        status = error.status if isinstance(error, ProviderError) else None
        failures = record_check(state, "api", False)
        if status in (401, 403) or failures >= 2:
            condition(state, "api", 2, now, "TRIGGER ALARM · iMenu: Resend indisponível",
                      "Não foi possível consultar as entregas Resend.", status)
    else:
        record_check(state, "api", True)
        condition(state, "api", 0, now, "", "Consulta de entregas Resend restabelecida.")
        try:
            requests = read_confirmation_requests()
        except (OSError, ValueError, KeyError, subprocess.SubprocessError):
            condition(state, "requests", 1, now, "iMenu: monitor de e-mail",
                      "Não foi possível consultar solicitações de confirmação no Auth.")
            assess_delivery(state, None, messages, now, retry_confirmation, persist)
        else:
            condition(state, "requests", 0, now, "", "Consulta de confirmações do Auth restabelecida.")
            assess_delivery(state, requests, messages, now, retry_confirmation, persist)
        try:
            assess_usage(state, resend_get(key, "/usage"), now)
        except (ProviderError, ValueError, TypeError):
            condition(state, "usage", 1, now, "iMenu: consulta de limites Resend",
                      "Não foi possível consultar os limites de envio.")
        else:
            condition(state, "usage", 0, now, "", "Consulta de limites Resend restabelecida.")

    # Keep deduplication and retry reservations across process restarts.
    for name in ("alerts", "retries", "active"):
        state[name] = {key: value for key, value in state[name].items()
                       if value["at"] >= now - RETENTION or
                       (name == "alerts" and not value["notified"])}
    persist()
    flush_alerts(state, root, persist)
    print("IMENU_EMAIL_MONITOR_OK")


if __name__ == "__main__":
    import sys
    if sys.argv[1:] == ["--check"]:
        env = container_env("supabase-auth")
        smtp_check(env)
        key = env["GOTRUE_SMTP_PASS"]
        messages = read_confirmation_emails(key, time.time())
        requests = read_confirmation_requests()
        usage = resend_get(key, "/usage")
        print(json.dumps({"smtp": "ok", "confirmations": len(messages),
                          "requests": len(requests), "usage": usage["emails"]}))
    else:
        run()
