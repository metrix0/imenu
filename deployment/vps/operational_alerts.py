#!/usr/bin/env python3
"""Read-only iMenu operational checks and deduplicated ntfy alerts.

Called by the existing five-minute host monitor. Aggregate SQL and cron checks
run no more than once every 15 minutes; no customer data is exported.
"""
import collections
import datetime
import json
import os
import pathlib
import re
import subprocess
import time
import urllib.parse
import urllib.request

DEEP_SECONDS = 15 * 60
STATE_NAME = "operational-alert-state.json"
METRICS = {
    "owner_push_missing_event": (3, "eligible orders missing a push dispatch event"),
    "printer_recent_failures": (3, "recent failed print jobs"),
    "wa_webhooks_stuck": (3, "WhatsApp webhooks stalled"),
    "wa_webhooks_failed": (3, "recent failed WhatsApp webhooks"),
    "wa_delivery_failures": (2, "repeated WAHA webhook delivery failures"),
    "wa_outbound_failed": (3, "recent failed WhatsApp messages"),
    "billing_webhooks_stuck": (1, "unprocessed billing webhooks"),
    "payout_failed_today": (1, "failed payout automation runs"),
}
# Escalate customer-impacting failures; resource pressure and maintenance
# warnings keep the normal notification title.
CRITICAL_OPERATIONS = {
    "owner_push_missing_event",
    "printer_recent_failures",
    "wa_webhooks_stuck",
    "wa_webhooks_failed",
    "billing_webhooks_stuck",
    "payout_failed_today",
}
CRITICAL_CONTAINERS = {
    "imenu-production-app",
    "supabase-db",
    "supabase-auth",
    "supabase-envoy",
    "supabase-rest",
    "supabase-storage",
    "imenu-kinghost-waha",
}


def sustained_resource_alerts(cpu_percent, swap_percent, memory_pressure, elapsed, previous):
    """CPU covers the preceding interval; swap requires consecutive pressured samples."""
    valid_interval = 0 < elapsed <= 450
    durations = {}
    alerts = []
    for threshold, seconds in ((80, 900), (90, 600)):
        for resource, value, eligible in (("cpu", cpu_percent, True),
                                          ("swap", swap_percent, memory_pressure)):
            key = f"{resource}-over-{threshold}-percent"
            if not eligible or value is None or value < threshold:
                continue
            duration = 0
            if valid_interval:
                if resource == "cpu" or key in previous:
                    duration = previous.get(key, 0) + elapsed
            durations[key] = duration
            if duration >= seconds:
                alerts.append(key)
    return alerts, durations


def resource_alert(key):
    return key.startswith("host:container-memory-over-") or key in {
        f"host:{resource}-over-{threshold}-percent"
        for resource in ("memory", "disk", "cpu", "swap") for threshold in (80, 90)
    }


def is_critical(key):
    if key.startswith("host:container-memory-over-90-percent:"):
        return True
    if key in {"host:application-health", "host:memory-over-90-percent", "host:disk-over-90-percent", "host:cpu-over-90-percent", "host:swap-over-90-percent"}:
        return True
    if key.startswith("host:container:"):
        return key.removeprefix("host:container:") in CRITICAL_CONTAINERS
    if key.startswith("operation:"):
        return key.removeprefix("operation:") in CRITICAL_OPERATIONS
    return key in {"cron_failed:daily-payout", "cron_failed:reconcile-payouts"}


TIMERS = (
    "addon-expiry-whatsapp", "daily-payout", "ia-vendas-analysis",
    "reconcile-payouts", "storage-cleanup",
)
SQL = """
WITH failed_print_jobs AS (
    SELECT restaurant_id, last_error FROM public.print_jobs
    WHERE status='failed' AND attempts > 0
      AND last_error IS DISTINCT FROM 'Impressão expirada após 72 horas na fila.'
      AND created_at > now()-interval '1 hour'
), print_failure_summary AS (
    SELECT count(*) AS total, count(DISTINCT restaurant_id) AS restaurants,
           count(*) FILTER (WHERE last_error ~* '^Opening COM[0-9]+:'
             OR last_error IN (
                'O Windows não confirmou o envio a tempo. Confira o papel e a fila do Windows antes de reimprimir manualmente.',
                'A impressora selecionada não foi encontrada no Windows. Confira a conexão e clique em Procurar novamente.',
                'Tempo limite ao comunicar com a impressora Bluetooth.'
             )) AS local_errors
    FROM failed_print_jobs
)
SELECT json_build_object(
  'owner_push_missing_event', (SELECT count(*) FROM public.orders o
    WHERE o.status::text IN ('pending_physical_payment','paid','preparing','delivering')
      AND o.created_at < now()-interval '10 minutes'
      AND o.created_at > now()-interval '2 hours'
      AND (o.payment_paid_at IS NULL OR o.payment_paid_at < now()-interval '10 minutes')
      AND EXISTS (SELECT 1 FROM public.owner_push_subscriptions s
        WHERE s.restaurant_id=o.restaurant_id AND s.enabled=true
          AND s.created_at <= o.created_at)
      AND NOT EXISTS (SELECT 1 FROM public.owner_push_order_events e WHERE e.order_id=o.id)),
  'owner_push_unretrieved', (SELECT count(*) FROM public.owner_push_notifications n
    JOIN public.owner_push_subscriptions s ON s.id=n.subscription_id
    WHERE n.tag LIKE 'order-%' AND n.delivered_at IS NULL AND s.enabled=true
      AND n.created_at < now()-interval '2 minutes'
      AND n.created_at > now()-interval '1 hour'),
  'printer_recent_failures', (SELECT total FROM print_failure_summary),
  'printer_affected_restaurants', (SELECT restaurants FROM print_failure_summary),
  'printer_local_device_errors', (SELECT local_errors FROM print_failure_summary),
  'wa_webhooks_stuck', (SELECT count(*) FROM public.whatsapp_webhook_events
    WHERE status='processing' AND received_at < now()-interval '15 minutes'
      AND received_at > now()-interval '4 hours'),
  'wa_webhooks_failed', (SELECT count(*) FROM public.whatsapp_webhook_events
    WHERE status='failed' AND received_at > now()-interval '1 hour'),
  'wa_outbound_failed', (SELECT count(*) FROM public.whatsapp_outbound_messages
    WHERE status='failed' AND created_at > now()-interval '1 hour'
      AND last_error IS DISTINCT FROM 'Número não existe no WhatsApp.'),
  'billing_webhooks_stuck', (SELECT count(*) FROM public.billing_webhook_events
    WHERE processed_at IS NULL AND received_at < now()-interval '15 minutes'
      AND received_at > now()-interval '4 hours'),
  'payout_failed_today', (SELECT count(*) FROM public.payout_automation_runs
    WHERE status IN ('failed','error') AND created_at > now()-interval '24 hours')
)::text
"""



def webhook_delivery_responses(log_text):
    for line in log_text.splitlines():
        if "WebhookSender/" not in line:
            continue
        code = re.search(r"POST request was sent with status code:\s*(\d{3})", line)
        delivery_id = re.search(r'"id"\s*:\s*"([^"]+)"', line)
        destination = re.search(r'"url"\s*:\s*"([^"]+)"', line)
        if code and delivery_id and destination:
            yield line, destination.group(1), delivery_id.group(1), int(code.group(1))


def summarize_webhook_delivery(log_text):
    """Use WAHA sender responses, not inbound webhook processing or WAHA uptime."""
    # A successful retry supersedes a failed attempt for that delivery.
    results = {(destination, delivery_id): status
               for _, destination, delivery_id, status in webhook_delivery_responses(log_text)}
    delivered = sum(200 <= code < 300 for code in results.values())
    failures = {}
    for (destination, _), code in results.items():
        if code < 200 or code >= 300:
            failures.setdefault(destination, []).append(code)
    worst = max(failures.values(), key=len, default=[])
    failed = sum(map(len, failures.values()))
    status = collections.Counter(worst).most_common(1)[0][0] if worst else (200 if delivered else None)
    state = "failed" if len(worst) >= 2 else "degraded" if failed else "connected" if delivered else "unverified"
    detail = (f"HTTP {status}: {len(worst)} falhas no mesmo destino; {delivered} entregas OK (15 min)."
              if worst else f"{delivered} entregas OK, sem falhas (15 min)."
              if delivered else "Nenhuma resposta de webhook observada nos últimos 15 min.")
    return {"state": state, "http_status": status, "detail": detail,
            "failures": failed, "delivered": delivered, "worst_failures": len(worst)}


def read_waha_logs(since):
    output = subprocess.run(["docker", "logs", "--timestamps", "--since", since, "--tail", "15000",
                             "imenu-kinghost-waha"], capture_output=True, text=True,
                            check=True, timeout=12)
    # Docker sends stdout and stderr separately. Keep the final retry in timestamp order.
    return "\n".join(sorted((output.stdout + "\n" + output.stderr).splitlines()))


def check_waha_webhook_delivery():
    try:
        result = summarize_webhook_delivery(read_waha_logs("15m"))
    except (OSError, subprocess.SubprocessError):
        result = {"state": "unverified", "http_status": None,
                  "detail": "Não foi possível consultar as respostas do WAHA.",
                  "failures": 0, "delivered": 0, "worst_failures": 0}
    result["checked_at"] = datetime.datetime.now(datetime.timezone.utc).isoformat()
    return result


OFFICIAL_SESSIONS = {"imenu-support": "Suporte", "imenu-blast": "Blast"}
PRODUCTION_WEBHOOKS = {"https://www.imenuapp.com.br/api/webhooks/waha", "https://imenuapp.com.br/api/webhooks/waha"}


def confirmed_waha_alarms(log_text):
    if any(re.search(r"Client outdated\s*\(405\)\s*connect failure", line, re.IGNORECASE)
           for line in log_text.splitlines()):
        day = datetime.datetime.now(datetime.timezone.utc).date().isoformat()
        yield ("ALARM TRIGGER · Cliente WAHA desatualizado",
               "O WhatsApp rejeitou a versão do cliente do WAHA (405 Client outdated). Confira a versão e a reconexão das sessões.",
               "Compatibilidade WAHA", 405, f"waha:client-outdated:{day}")

    results = {}
    cutoff = datetime.datetime.now(datetime.timezone.utc) - datetime.timedelta(seconds=15)
    for line, destination, delivery_id, status in webhook_delivery_responses(log_text):
        if destination not in PRODUCTION_WEBHOOKS or not re.search(r'"event"\s*:\s*"message"', line):
            continue
        for session in OFFICIAL_SESSIONS:
            if f"session:{session} - " in line:
                timestamp = line.split(" ", 1)[0]
                try:
                    observed_at = datetime.datetime.fromisoformat(timestamp.replace("Z", "+00:00"))
                except ValueError:
                    break
                results[(session, delivery_id)] = (status, observed_at)
                break
    for session, label in OFFICIAL_SESSIONS.items():
        status = next((status for (name, _), (status, observed_at) in reversed(results.items())
                       if name == session and observed_at <= cutoff and not 200 <= status < 300), None)
        if status is not None:
            yield (f"ALARM TRIGGER · WhatsApp {label}: falha de recebimento",
                   f"O WAHA não conseguiu entregar ao iMenu um webhook de mensagem (HTTP {status}).",
                   f"Recebimento WhatsApp {label}", status, f"waha:inbound:{session}")


def read_state(path):
    try:
        data = json.loads(path.read_text())
        if isinstance(data, dict):
            return data
    except (FileNotFoundError, ValueError, OSError):
        pass
    return {}


def aggregate_metrics():
    # The existing local Supabase database; no network/API calls or data changes.
    cmd = ["docker", "exec", "-e", "PGOPTIONS=-c statement_timeout=2500",
           "supabase-db", "psql", "-U", "supabase_admin", "-d", "postgres",
           "-X", "-A", "-t", "-v", "ON_ERROR_STOP=1", "-c", SQL]
    output = subprocess.run(cmd, capture_output=True, text=True, check=True, timeout=8)
    values = json.loads(output.stdout.strip())
    return {key: int(value) for key, value in values.items()}


def sample_operation_metrics(metrics):
    sampled = {
        "operation:" + name: metrics[name]
        for name, (threshold, _) in METRICS.items()
        if metrics.get(name, 0) >= threshold
    }
    printer_key = "operation:printer_recent_failures"
    total = sampled.get(printer_key, 0)
    # Silence only positive evidence of a local device issue at one restaurant.
    # Unknown errors or failures at multiple restaurants retain the critical alarm.
    if (total and metrics.get("printer_affected_restaurants") == 1
            and metrics.get("printer_local_device_errors") == total):
        sampled["operation:printer_local_failures"] = sampled.pop(printer_key)
    return sampled


def scheduled_jobs():
    issues = {}
    for name in TIMERS:
        timer = "imenu-job-" + name + ".timer"
        service = "imenu-job-" + name + ".service"
        active = subprocess.run(["systemctl", "is-active", "--quiet", timer],
                                timeout=2).returncode == 0
        if not active:
            issues["timer_inactive:" + name] = 1
        check = subprocess.run(["systemctl", "show", service, "-p", "Result", "--value"],
                               capture_output=True, text=True, timeout=2)
        if check.returncode == 0 and check.stdout.strip() not in ("", "success"):
            issues["cron_failed:" + name] = 1
    return issues


def notify(root, title, message, *, source="vps-monitor", operation=None, http_status=None, incident_key=None, trigger=None, url="https://www.imenuapp.com.br/api/notify"):
    secret = None
    for line in (root / "secrets/app-production.env").read_text().splitlines():
        if line.startswith("CRON_SECRET="):
            secret = line.split("=", 1)[1].strip().strip("\"'")
    if not secret:
        raise RuntimeError("Existing CRON_SECRET was not found")
    alarm = "TRIGGER ALARM" in title or "ALARM TRIGGER" in title
    payload = {"source": source, "title": title, "message": message,
               "severity": "critical" if alarm else "info" if "recovered" in title else "warning"}
    if trigger is not None:
        payload["trigger"] = trigger
    if operation:
        payload["operation"] = operation
    if http_status is not None:
        payload["httpStatus"] = http_status
    if incident_key:
        payload["incidentKey"] = incident_key
    request = urllib.request.Request(url,
        data=json.dumps(payload).encode("utf-8"),
        headers={"Authorization": "Bearer " + secret, "Content-Type": "application/json"}, method="POST")
    with urllib.request.urlopen(request, timeout=12) as response:
        if response.status < 200 or response.status >= 300:
            raise RuntimeError("Central alert delivery failed")
        try:
            result = json.load(response)
        except ValueError as error:
            raise RuntimeError("Invalid central alert response") from error
        if not isinstance(result, dict):
            raise RuntimeError("Invalid central alert response")
        if result.get("maintenanceSuppressed") is True:
            return False
        if result.get("success") is True:
            return True
        if result.get("skipped") is True:
            # Acknowledge intentional skips without claiming a publication.
            # Preserve existing incident deduplication and retry behavior.
            print("IMENU_NTFY_SKIPPED")
            return True
        raise RuntimeError("Central alert delivery failed")


def split_waha_alerts(items):
    """Never allow maintenance to mute another service in a grouped host alarm."""
    waha = [key for key in items if key == "host:container:imenu-kinghost-waha"
            or key in {"operation:wa_webhooks_stuck", "operation:wa_webhooks_failed",
                       "operation:wa_delivery_failures", "operation:wa_outbound_failed"}]
    other = [key for key in items if key not in waha]
    return [group for group in (other, waha) if group]


def inspect(root, host_alerts, dry_run=False):
    state_path = root / "ops" / STATE_NAME
    state = read_state(state_path)
    entries = state.get("entries", {})
    if not isinstance(entries, dict):
        entries = {}
    # Retire obsolete order-notified and queue-delay alarms without fake recoveries.
    entries.pop("operation:orders_unnotified", None)
    # Devices can be offline; stop alerting (or sending recovery notices) for missed fetches.
    entries.pop("operation:owner_push_unretrieved", None)
    for key in list(entries):
        if key == "operation:printer_queue_delayed" or key.startswith("operation:printer_queue_delayed:"):
            entries.pop(key, None)
    now = time.time()
    deep_due = now - float(state.get("last_deep_at", 0)) >= DEEP_SECONDS
    sampled = {"host:" + alert: 1 for alert in host_alerts}
    metrics = state.get("metrics", {})
    for old_metric in ("orders_unnotified", "printer_queue_delayed", "printer_stalled_by_restaurant"):
        metrics.pop(old_metric, None)
    deep_error = None
    if deep_due:
        try:
            metrics = aggregate_metrics()
            delivery = check_waha_webhook_delivery()
            state["webhook_delivery"] = delivery
            metrics["wa_delivery_failures"] = delivery["worst_failures"]
            sampled.update(sample_operation_metrics(metrics))
            sampled.update(scheduled_jobs())
        except (OSError, ValueError, subprocess.SubprocessError) as error:
            deep_error = type(error).__name__
            sampled["operation:metrics_unavailable"] = 1
        state["last_deep_at"] = now
        state["metrics"] = metrics
    else:
        # Deep samples are only evaluated on their actual 15-minute cadence.
        pass

    keys = set(sampled)
    keys.update(k for k in entries if k.startswith("host:"))
    if deep_due:
        keys.update(k for k in entries if not k.startswith("host:"))
    for key in keys:
        old = entries.get(key, {"streak": 0, "notified": False})
        present = key in sampled
        entries[key] = {
            "streak": int(old.get("streak", 0)) + 1 if present else 0,
            "notified": bool(old.get("notified", False)),
            "value": sampled.get(key, 0),
        }

    new_alarms = [key for key, value in entries.items()
                  if value["streak"] >= (1 if resource_alert(key) else 2) and not value["notified"]]
    recovered = [key for key, value in entries.items()
                 if value["streak"] == 0 and value["notified"]]
    notification_error = None
    if not dry_run:
        try:
            for title, message, operation, code, key in confirmed_waha_alarms(read_waha_logs("6m")):
                notify(root, title, message, source="waha", operation=operation,
                       http_status=code, incident_key=key)
            state.pop("waha_alarms_seen", None)
        except (OSError, RuntimeError, subprocess.SubprocessError) as error:
            print("IMENU_WAHA_ALARM_CHECK_FAILED", type(error).__name__)
        # Critical conditions ring on every actual sample. A deep operational
        # check is sampled every 15 minutes, host checks every five minutes.
        critical_alarms = [key for key, value in entries.items()
                           if is_critical(key) and value["streak"] >= (1 if resource_alert(key) else 2)
                           and (key in keys or not value["notified"])]
        webhook_key = "operation:wa_delivery_failures"
        local_printer_key = "operation:printer_local_failures"
        normal_alarms = [key for key in new_alarms if not is_critical(key)
                         and key not in (webhook_key, local_printer_key)]
        if local_printer_key in new_alarms:
            try:
                notify(root, "iMenu: operational alert",
                       f"{local_printer_key} ({entries[local_printer_key]['value']})",
                       trigger="none")
                entries[local_printer_key]["notified"] = True
            except (OSError, RuntimeError) as error:
                notification_error = type(error).__name__
                print("IMENU_LOCAL_PRINTER_ALERT_FAILED", notification_error)
        if webhook_key in new_alarms:
            delivery = state.get("webhook_delivery", {})
            code = delivery.get("http_status")
            try:
                if notify(root, f"iMenu: falha de entrega WAHA (HTTP {code or 'erro'})",
                          f"{entries[webhook_key]['value']} entregas com falha para o mesmo destino.",
                          source="waha-webhook-delivery", operation="Entrega de webhook",
                          http_status=code) is not False:
                    entries[webhook_key]["notified"] = True
            except (OSError, RuntimeError) as error:
                notification_error = type(error).__name__
                print("IMENU_NTFY_FAILED", notification_error)
        groups = [(title, group, acknowledged, critical)
                  for title, items, acknowledged, critical in [
                      ("TRIGGER ALARM · iMenu: critical alert", critical_alarms, True, True),
                      ("iMenu: operational alert", normal_alarms, True, False),
                      ("iMenu: recovered", recovered, False, False),
                  ] for group in (split_waha_alerts(items) if acknowledged else [items])]
        for title, items, acknowledged, critical in groups:
            if not items:
                continue
            lines = [key + ((" (" + str(entries[key]["value"]) + ")") if acknowledged else "")
                     for key in sorted(items)]
            message = "\n".join((["TRIGGER ALARM"] if critical else []) + lines)
            try:
                if notify(root, title, message) is not False:
                    for key in items:
                        entries[key]["notified"] = acknowledged
            except (OSError, RuntimeError) as error:
                notification_error = type(error).__name__
                print("IMENU_NTFY_FAILED", notification_error)
        state["entries"] = {key: value for key, value in entries.items()
                            if value["streak"] or value["notified"]}
        state_path.parent.mkdir(parents=True, exist_ok=True)
        tmp = state_path.with_suffix(".tmp")
        tmp.write_text(json.dumps(state))
        os.replace(tmp, state_path)

    active = sorted(key for key, value in entries.items() if value["streak"] or value["notified"])
    return {
        "checked_at": datetime.datetime.now(datetime.timezone.utc).isoformat(),
        "deep_checked": bool(deep_due),
        "deep_error": deep_error,
        "ok": not active,
        "alerts": active,
        "metrics": metrics,
        "webhook_delivery": state.get("webhook_delivery"),
        "notification_error": notification_error,
    }


if __name__ == "__main__":
    root = pathlib.Path("/opt/imenu-migration")
    print(json.dumps(inspect(root, [], dry_run=True)))
