import importlib.util
import pathlib
import unittest
import tempfile
from unittest.mock import patch

PATH = pathlib.Path(__file__).resolve().parents[1] / "operational_alerts.py"
spec = importlib.util.spec_from_file_location("operational_alerts", PATH)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)


class ResourceAlertTests(unittest.TestCase):
    def test_thresholds_and_immediate_delivery(self):
        for resource in ("memory", "disk", "cpu", "swap", "container-memory"):
            suffix = ":proxy" if resource == "container-memory" else ""
            warning = f"host:{resource}-over-80-percent{suffix}"
            alarm = f"host:{resource}-over-90-percent{suffix}"
            self.assertTrue(module.resource_alert(warning))
            self.assertTrue(module.resource_alert(alarm))
            self.assertFalse(module.is_critical(warning))
            self.assertTrue(module.is_critical(alarm))
        self.assertFalse(module.resource_alert("host:application-health"))

    def test_cpu_sustained_and_reset(self):
        previous = {}
        expected = [[], ["cpu-over-90-percent"], ["cpu-over-80-percent", "cpu-over-90-percent"]]
        for alerts_expected in expected:
            alerts, previous = module.sustained_resource_alerts(90, None, False, 300, previous)
            self.assertEqual(alerts, alerts_expected)
        self.assertEqual(module.sustained_resource_alerts(79, None, False, 300, previous), ([], {}))
        self.assertEqual(module.sustained_resource_alerts(95, None, False, 900, previous)[0], [])

    def test_swap_requires_pressure_and_elapsed_time(self):
        previous = {}
        for index in range(4):
            alerts, previous = module.sustained_resource_alerts(None, 99, True, 300, previous)
            expected = [] if index < 2 else ["swap-over-90-percent"] if index == 2 else ["swap-over-80-percent", "swap-over-90-percent"]
            self.assertEqual(alerts, expected)
        self.assertEqual(module.sustained_resource_alerts(None, 99, False, 300, previous), ([], {}))
        self.assertEqual(module.sustained_resource_alerts(None, None, True, 300, previous), ([], {}))
        self.assertEqual(module.sustained_resource_alerts(None, 99, True, 900, previous)[0], [])

    def test_critical_alarm_repeats_while_warning_and_recovery_are_deduplicated(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            with patch.object(module, "aggregate_metrics", return_value={}), patch.object(module, "check_waha_webhook_delivery", return_value={"worst_failures":0}), patch.object(module, "scheduled_jobs", return_value={}), patch.object(module, "read_waha_logs", return_value=""), patch.object(module, "notify", return_value=True) as notify:
                module.inspect(root, ["memory-over-80-percent"])
                self.assertEqual(notify.call_count, 1)
                self.assertEqual(notify.call_args.args[1], "iMenu: operational alert")
                module.inspect(root, ["memory-over-80-percent"])
                self.assertEqual(notify.call_count, 1)
                module.inspect(root, ["memory-over-80-percent", "memory-over-90-percent"])
                self.assertEqual(notify.call_count, 2)
                self.assertIn("TRIGGER ALARM", notify.call_args.args[1])
                module.inspect(root, ["memory-over-80-percent", "memory-over-90-percent"])
                self.assertEqual(notify.call_count, 3)
                module.inspect(root, [])
                self.assertEqual(notify.call_count, 4)
                self.assertEqual(notify.call_args.args[1], "iMenu: recovered")

    def test_operational_alarm_repeats_on_deep_checks(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            with patch.object(module, "aggregate_metrics", return_value={"billing_webhooks_stuck": 1}), \
                 patch.object(module, "check_waha_webhook_delivery", return_value={"worst_failures": 0}), \
                 patch.object(module, "scheduled_jobs", return_value={}), \
                 patch.object(module, "read_waha_logs", return_value=""), \
                 patch.object(module.time, "time", return_value=1000) as clock, \
                 patch.object(module, "notify", return_value=True) as notify:
                module.inspect(root, [])
                clock.return_value = 1900
                module.inspect(root, [])
                self.assertEqual(notify.call_count, 1)
                clock.return_value = 2200
                module.inspect(root, [])
                self.assertEqual(notify.call_count, 1)
                clock.return_value = 2800
                module.inspect(root, [])
                self.assertEqual(notify.call_count, 2)

    def test_waha_client_alarm_repeats_on_each_log_check(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            with patch.object(module, "aggregate_metrics", return_value={}), \
                 patch.object(module, "check_waha_webhook_delivery", return_value={"worst_failures": 0}), \
                 patch.object(module, "scheduled_jobs", return_value={}), \
                 patch.object(module, "read_waha_logs", return_value="Client outdated (405) connect failure"), \
                 patch.object(module, "notify", return_value=True) as notify:
                module.inspect(root, [])
                module.inspect(root, [])
                self.assertEqual(notify.call_count, 2)
                self.assertTrue(all(call.kwargs["source"] == "waha" for call in notify.call_args_list))
