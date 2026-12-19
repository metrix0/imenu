import importlib.util
import json
import pathlib
import tempfile
import unittest
from unittest.mock import patch, MagicMock

PATH = pathlib.Path(__file__).resolve().parents[1] / "operational_alerts.py"
spec = importlib.util.spec_from_file_location("operational_alerts", PATH)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

LOCAL = "operation:printer_local_failures"
WIDER = "operation:printer_recent_failures"


class PrinterAlertTests(unittest.TestCase):
    def metrics(self, total=3, stores=1, local=3):
        return {"printer_recent_failures": total,
                "printer_affected_restaurants": stores,
                "printer_local_device_errors": local}

    def test_local_errors_are_separate_and_silent(self):
        self.assertEqual(module.sample_operation_metrics(self.metrics()), {LOCAL: 3})
        self.assertFalse(module.is_critical(LOCAL))
        self.assertTrue(module.is_critical(WIDER))

    def test_wider_unknown_or_missing_evidence_remains_critical(self):
        for metrics in (self.metrics(stores=2), self.metrics(local=2),
                        {"printer_recent_failures": 3}):
            with self.subTest(metrics=metrics):
                self.assertEqual(module.sample_operation_metrics(metrics), {WIDER: 3})

    def test_existing_threshold_and_other_metrics_are_preserved(self):
        self.assertEqual(module.sample_operation_metrics(self.metrics(2, 1, 2)), {})
        metrics = dict(self.metrics(), wa_webhooks_failed=4)
        self.assertEqual(module.sample_operation_metrics(metrics),
                         {LOCAL: 3, "operation:wa_webhooks_failed": 4})

    def test_local_warning_does_not_prevent_later_wider_alarm(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            state_path = root / "ops" / module.STATE_NAME
            state_path.parent.mkdir()
            state_path.write_text(json.dumps({"last_deep_at": 0, "entries": {
                LOCAL: {"streak": 1, "notified": False, "value": 3}
            }}))
            with patch.object(module, "aggregate_metrics", return_value=self.metrics()) as metrics, \
                 patch.object(module, "check_waha_webhook_delivery", return_value={"worst_failures": 0}), \
                 patch.object(module, "scheduled_jobs", return_value={}), \
                 patch.object(module, "read_waha_logs", return_value=""), \
                 patch.object(module, "notify") as notify:
                module.inspect(root, [])
                notify.assert_called_once_with(root, "iMenu: operational alert", LOCAL + " (3)", trigger="none")
                state = json.loads(state_path.read_text())
                self.assertTrue(state["entries"][LOCAL]["notified"])
                metrics.return_value = self.metrics(stores=2)
                for _ in range(2):
                    state = json.loads(state_path.read_text())
                    state["last_deep_at"] = 0
                    state_path.write_text(json.dumps(state))
                    module.inspect(root, [])
                self.assertTrue(any(call.args[1] == "TRIGGER ALARM · iMenu: critical alert"
                                    and WIDER + " (3)" in call.args[2]
                                    for call in notify.call_args_list))


    def test_maintenance_never_acknowledges_suppressed_host_alarm(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            state_path = root / "ops" / module.STATE_NAME
            state_path.parent.mkdir()
            waha = "host:container:imenu-kinghost-waha"
            other = "host:container:supabase-db"
            state_path.write_text(json.dumps({"last_deep_at": 0, "entries": {
                key: {"streak": 1, "notified": False, "value": 1} for key in (waha, other)
            }}))
            with patch.object(module, "aggregate_metrics", return_value={}), \
                 patch.object(module, "check_waha_webhook_delivery", return_value={"worst_failures": 0}), \
                 patch.object(module, "scheduled_jobs", return_value={}), \
                 patch.object(module, "read_waha_logs", return_value=""), \
                 patch.object(module, "notify", side_effect=lambda root, title, message, **kwargs: waha not in message) as notify:
                module.inspect(root, [waha.removeprefix("host:"), other.removeprefix("host:")])
                state = json.loads(state_path.read_text())
                self.assertFalse(state["entries"][waha]["notified"])
                self.assertTrue(state["entries"][other]["notified"])
                self.assertEqual(notify.call_count, 2)
                notify.side_effect = None
                notify.return_value = True
                notify.reset_mock()
                module.inspect(root, [waha.removeprefix("host:"), other.removeprefix("host:")])
                self.assertEqual(notify.call_count, 2)
                notify.assert_any_call(root, "TRIGGER ALARM · iMenu: critical alert", "TRIGGER ALARM\n" + waha + " (1)")
                notify.assert_any_call(root, "TRIGGER ALARM · iMenu: critical alert", "TRIGGER ALARM\n" + other + " (1)")
                self.assertTrue(json.loads(state_path.read_text())["entries"][waha]["notified"])


class NotificationResponseTests(unittest.TestCase):
    def test_publication_and_intentional_skips_preserve_acknowledgement(self):
        cases = [
            ({"success": True}, True),
            ({"success": False, "skipped": True}, True),
            ({"success": False, "skipped": True, "maintenanceSuppressed": True}, False),
            ({"success": True, "maintenanceSuppressed": True}, False),
        ]
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            (root / "secrets").mkdir()
            (root / "secrets/app-production.env").write_text("CRON_SECRET=test")
            for payload, expected in cases:
                with self.subTest(payload=payload):
                    response = MagicMock()
                    response.__enter__.return_value.status = 200
                    with patch.object(module.urllib.request, "urlopen", return_value=response), \
                         patch.object(module.json, "load", return_value=payload):
                        self.assertIs(module.notify(root, "test", "test"), expected)

    def test_unacknowledged_response_is_a_failure(self):
        with tempfile.TemporaryDirectory() as temp:
            root = pathlib.Path(temp)
            (root / "secrets").mkdir()
            (root / "secrets/app-production.env").write_text("CRON_SECRET=test")
            response = MagicMock()
            response.__enter__.return_value.status = 200
            with patch.object(module.urllib.request, "urlopen", return_value=response), \
                 patch.object(module.json, "load", return_value={"success": False}):
                with self.assertRaises(RuntimeError):
                    module.notify(root, "test", "test")


if __name__ == "__main__":
    unittest.main()
