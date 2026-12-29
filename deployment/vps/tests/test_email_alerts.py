import pathlib
import smtplib
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
import email_alerts as monitor


NOW = 1_800_000_000
EMAIL = "qa@example.test"
OTHER = "other@example.test"


def state():
    return {key: {} for key in ("alerts", "conditions", "retries", "active", "checks")}


def user(email=EMAIL, age=180, confirmed=False):
    return {"id": email, "email": email, "at": NOW - age, "confirmed": confirmed}


def mail(status, email=EMAIL, age=180, identifier="first"):
    return {"id": identifier, "email": email, "at": NOW - age, "status": status}


class DeliveryTests(unittest.TestCase):
    def setUp(self):
        self.state = state()
        self.retry = Mock()
        self.persist = Mock()

    def assess(self, messages, requests=None, now=NOW):
        if requests is None:
            requests = {EMAIL: user()}
        monitor.assess_delivery(self.state, requests, messages, now, self.retry, self.persist)

    def test_sent_waits_two_minutes_and_alarms_only_after_the_retry_times_out(self):
        self.assess([mail("sent", age=119)], {EMAIL: user(age=119)})
        self.retry.assert_not_called()
        self.assertFalse(self.state["alerts"])
        self.assess([mail("sent", age=120)], {EMAIL: user(age=120)})
        self.retry.assert_called_once_with(EMAIL)
        self.assertFalse(self.state["alerts"])

        messages = [mail("sent", age=120), mail("sent", age=-10, identifier="second")]
        requests = {EMAIL: user(age=-10)}
        self.assess(messages, requests, NOW + 129)
        self.assertFalse(self.state["alerts"])
        self.assess(messages, requests, NOW + 130)
        self.assertIn("TRIGGER ALARM", self.state["alerts"]["retry:first"]["title"])
        self.assess(messages, requests, NOW + 180)
        self.assertEqual(list(self.state["alerts"]), ["retry:first"])
        self.retry.assert_called_once_with(EMAIL)

    def test_missing_request_alerts_after_two_minutes(self):
        self.assess([], {EMAIL: user(age=119)})
        self.assertFalse(self.state["alerts"])
        self.assess([], {EMAIL: user(age=120)})
        self.assertEqual(len(self.state["alerts"]), 1)
        self.assertTrue(next(iter(self.state["alerts"])).startswith("missing:"))

    def test_sent_then_automatic_retry_delivered_or_rejected(self):
        for status in ("delivered", "failed", "bounced"):
            with self.subTest(status=status):
                self.state = state()
                self.retry.reset_mock()
                self.assess([mail("sent", age=120)])
                self.assess([mail("sent"), mail(status, identifier="retry", age=-5)],
                            {EMAIL: user(age=-5)}, NOW + 10)
                self.retry.assert_called_once_with(EMAIL)
                if status == "delivered":
                    self.assertFalse(self.state["alerts"])
                    self.assertFalse(self.state["retries"])
                else:
                    self.assertIn("TRIGGER ALARM", self.state["alerts"]["retry:first"]["title"])

    def test_manual_resend_gets_its_own_grace_period(self):
        original = mail("sent")
        self.assess([original], {EMAIL: user(age=30)})
        self.assertFalse(self.state["alerts"])
        newer = mail("sent", age=30, identifier="manual")
        self.assess([original, newer], {EMAIL: user(age=30)})
        self.retry.assert_not_called()
        self.assertFalse(self.state["alerts"])
        self.assess([original, {**newer, "status": "delivered"}], {EMAIL: user(age=30)})
        self.retry.assert_not_called()
        self.assertFalse(self.state["alerts"])

    def test_sent_with_newer_unmatched_request_retries_after_its_own_timeout(self):
        self.assess([mail("sent")], {EMAIL: user(age=119)})
        self.retry.assert_not_called()
        self.assertFalse(self.state["alerts"])
        self.assess([mail("sent")], {EMAIL: user(age=120)})
        self.retry.assert_called_once_with(EMAIL)
        self.assertFalse(self.state["alerts"])

    def test_sent_requires_a_pending_account_to_retry(self):
        self.assess([mail("sent")], {EMAIL: user(confirmed=True)})
        self.assess([mail("sent")], {})
        monitor.assess_delivery(self.state, None, [mail("sent")], NOW, self.retry, self.persist)
        self.retry.assert_not_called()
        self.assertFalse(self.state["alerts"])

    def test_single_bounce_or_suppression_is_recorded_without_notification_or_retry(self):
        for status, prefix in (("bounced", "bounce"), ("suppressed", "suppressed")):
            with self.subTest(status=status):
                self.state = state()
                self.assess([mail(status, age=5)], {EMAIL: user(age=5)})
                self.assertTrue(self.state["alerts"][prefix + ":first"]["notified"])
                self.assertNotIn("multiple", self.state["conditions"])
                self.retry.assert_not_called()

    def test_failed_retries_once_before_alerting(self):
        self.assess([mail("failed")])
        self.assertFalse(self.state["alerts"])
        self.retry.assert_called_once_with(EMAIL)
        self.persist.assert_called()
        self.assess([mail("failed")], now=NOW + 60)
        self.assertFalse(self.state["alerts"])
        self.assess([mail("failed"), mail("failed", age=-65, identifier="second")],
                    {EMAIL: {**user(), "at": NOW + 60}}, NOW + 65)
        self.assertIn("retry:first", self.state["alerts"])
        self.retry.assert_called_once()

    def test_resend_cooldown_and_no_repeat_after_restart(self):
        self.assess([mail("failed", age=30)], {EMAIL: user(age=30)})
        self.retry.assert_not_called()
        self.assess([mail("failed", age=30)], {EMAIL: user(age=30)}, NOW + 30)
        self.retry.assert_called_once()
        # An accepted retry with no resulting email is itself a failure.
        self.assess([mail("failed", age=30)], {EMAIL: user(age=30)}, NOW + 150)
        self.assertIn("retry:first", self.state["alerts"])
        self.retry.assert_called_once()

    def test_retry_failure_http_response_alerts(self):
        self.retry.side_effect = monitor.ProviderError(429)
        self.assess([mail("failed")])
        self.assertIn("HTTP 429", self.state["alerts"]["retry:first"]["message"])

    def test_ambiguous_retry_response_waits_for_provider_delivery(self):
        self.retry.side_effect = monitor.ProviderError()
        self.assess([mail("failed")])
        self.assertFalse(self.state["alerts"])
        self.assess([mail("failed")], now=NOW + 120)
        self.assertIn("retry:first", self.state["alerts"])

    def test_successful_retry_does_not_alert(self):
        self.assess([mail("failed")])
        self.assess([mail("delivered", identifier="retry", age=-60), mail("failed")],
                    {EMAIL: {**user(), "at": NOW + 60}}, NOW + 60)
        self.assertFalse(self.state["alerts"])
        self.retry.assert_called_once()

    def test_confirmed_account_not_retried(self):
        self.assess([mail("failed")], {EMAIL: user(confirmed=True)})
        self.retry.assert_not_called()
        self.assertFalse(self.state["alerts"])

    def test_multiple_recipients_alarm_and_deduplication(self):
        messages = [mail("bounced"), mail("suppressed", identifier="same")]
        self.assess(messages)
        self.assertNotIn("multiple", self.state["conditions"])
        messages.append(mail("suppressed", OTHER, identifier="other"))
        self.assess(messages)
        self.assertIn("multiple", self.state["conditions"])
        with patch.object(monitor, "send_alert") as send:
            monitor.flush_alerts(self.state, pathlib.Path("."), self.persist)
        send.assert_called_once()
        self.assertIn("TRIGGER ALARM", send.call_args.args[1]["title"])
        self.retry.assert_not_called()
        count = len(self.state["alerts"])
        self.assess(messages, now=NOW + 30)
        self.assertEqual(len(self.state["alerts"]), count)

    def test_terminal_failures_outside_window_do_not_trigger_volume_alarm(self):
        self.assess([mail("bounced")])
        later = NOW + monitor.RECENT + 1
        self.assess([mail("bounced"), mail("suppressed", OTHER, age=-monitor.RECENT, identifier="other")],
                    {}, later)
        self.assertNotIn("multiple", self.state["conditions"])

    def test_individual_terminal_failure_recovery_is_silent(self):
        self.assess([mail("suppressed")])
        self.assess([mail("delivered", identifier="second", age=-60), mail("suppressed")],
                    {EMAIL: {**user(), "at": NOW + 60}}, NOW + 60)
        self.assertTrue(self.state["alerts"]["recovered:suppressed:first"]["notified"])
        self.retry.assert_not_called()
        with patch.object(monitor, "send_alert") as send:
            monitor.flush_alerts(self.state, pathlib.Path("."), self.persist)
        send.assert_not_called()

    def test_legacy_pending_bounce_notification_is_discarded(self):
        self.assess([mail("bounced")])
        self.state["alerts"]["bounce:first"]["notified"] = False
        with patch.object(monitor, "send_alert") as send:
            monitor.flush_alerts(self.state, pathlib.Path("."), self.persist)
        self.assertTrue(self.state["alerts"]["bounce:first"]["notified"])
        send.assert_not_called()

    def test_recovery_and_clock_skew(self):
        self.assess([mail("delivery_delayed", age=185)])
        self.assess([mail("delivered", age=185)], now=NOW + 60)
        self.assertIn("recovered:delayed:first", self.state["alerts"])
        self.assertFalse(self.state["active"])
        self.assertFalse(any(key.startswith("missing:") for key in self.state["alerts"]))

    def test_old_bounces_do_not_replay_at_activation(self):
        self.assess([mail("bounced", age=monitor.RECENT + 1)],
                    {EMAIL: user(age=monitor.RECENT + 1)})
        self.assertFalse(self.state["alerts"])

    def test_database_unavailable_does_not_invent_retry_or_missing_email(self):
        monitor.assess_delivery(self.state, None, [mail("failed"), mail("bounced", OTHER)],
                                NOW, self.retry, self.persist)
        self.retry.assert_not_called()
        self.assertIn("bounce:first", self.state["alerts"])
        self.assertEqual(len(self.state["alerts"]), 1)


class QuotaTests(unittest.TestCase):
    def test_daily_monthly_quota_warning_alarm_recovery(self):
        saved = state()
        def usage(daily, monthly):
            return {"emails": {"daily": {"used": daily, "limit": 100},
                               "monthly": {"used": monthly, "limit": 3000}}}
        monitor.assess_usage(saved, usage(79, 100), NOW)
        self.assertFalse(saved["alerts"])
        monitor.assess_usage(saved, usage(80, 100), NOW + 60)
        self.assertEqual(saved["conditions"]["quota:daily"]["level"], 1)
        monitor.assess_usage(saved, usage(95, 2850), NOW + 120)
        self.assertEqual(saved["conditions"]["quota:daily"]["level"], 2)
        self.assertEqual(saved["conditions"]["quota:monthly"]["level"], 2)
        monitor.assess_usage(saved, usage(96, 2900), NOW + 180)
        self.assertEqual(len(saved["alerts"]), 3)
        monitor.assess_usage(saved, usage(0, 100), NOW + 240)
        self.assertFalse(saved["conditions"])
        self.assertEqual(len(saved["alerts"]), 5)

    def test_unlimited_daily_cap(self):
        saved = state()
        monitor.assess_usage(saved, {"emails": {"daily": {"used": 1000, "limit": None},
                                               "monthly": {"used": 1000, "limit": 3000}}}, NOW)
        self.assertFalse(saved["alerts"])

    def test_retry_state_is_persisted(self):
        saved = state()
        saved["retries"][monitor.recipient_key(EMAIL)] = {"at": NOW, "original": "first", "error": None}
        with tempfile.TemporaryDirectory() as directory:
            path = pathlib.Path(directory) / monitor.STATE_FILE
            monitor.save_state(path, saved)
            self.assertEqual(monitor.read_state(path), saved)


class MonitorTests(unittest.TestCase):
    def test_smtp_authentication_failure_is_an_immediate_alarm(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "ops").mkdir()
            with (
                patch.object(monitor, "container_env", return_value={
                    "GOTRUE_SMTP_HOST": "smtp.resend.com", "GOTRUE_SMTP_PASS": "fixture"}),
                patch.object(monitor, "smtp_check", side_effect=smtplib.SMTPAuthenticationError(535, b"fixture")),
                patch.object(monitor, "auth_send_errors", return_value=[]),
                patch.object(monitor, "read_confirmation_emails", return_value=[]),
                patch.object(monitor, "read_confirmation_requests", return_value={}),
                patch.object(monitor, "resend_get", return_value={"emails": {
                    "daily": {"used": 1, "limit": 100}, "monthly": {"used": 1, "limit": 3000}}}),
                patch.object(monitor, "send_alert") as send,
            ):
                monitor.run(root)
                self.assertIn("TRIGGER ALARM", send.call_args.args[1]["title"])
                self.assertEqual(send.call_args.args[1]["status"], 535)

    def test_notification_requires_acknowledgement_and_correct_trigger(self):
        with tempfile.TemporaryDirectory() as directory:
            root = pathlib.Path(directory)
            (root / "secrets").mkdir()
            (root / "secrets/app-production.env").write_text("CRON_SECRET=fixture")
            entry = {"title": "TRIGGER ALARM · email", "message": "fixture", "status": None}
            with patch.object(monitor, "request_json", return_value={"success": False}) as request:
                with self.assertRaises(RuntimeError):
                    monitor.send_alert(root, entry)
                self.assertEqual(request.call_args.args[2]["trigger"], "alarm")
            with patch.object(monitor, "request_json", return_value={"success": True}):
                monitor.send_alert(root, entry)


if __name__ == "__main__":
    unittest.main()
