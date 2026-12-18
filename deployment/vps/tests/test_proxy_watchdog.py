import importlib.util
import json
import pathlib
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import Mock, patch

PATH = pathlib.Path(__file__).resolve().parents[1] / "proxy_watchdog.py"
spec = importlib.util.spec_from_file_location("proxy_watchdog", PATH)
w = importlib.util.module_from_spec(spec)
spec.loader.exec_module(w)
APP, PROXY = w.APP, w.PROXY


class ProxyWatchdogTests(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = pathlib.Path(tmp.name)
        self.state = {}
        self.info = {name: dict(id=name + "-id", started="one", restarts=0,
                                oom=False, status="running", code=0, health="healthy",
                                ip="172.18.0.10", pid="22") for name in w.SERVICES}
        self.codes = {APP: 200, PROXY: 308}
        self.events = self.enterContext(patch.object(w, "events", return_value={}))
        self.inspect = self.enterContext(patch.object(w, "inspect", side_effect=lambda n: self.info[n].copy()))
        self.probe = self.enterContext(patch.object(w, "probe", side_effect=lambda n, i, inside=False: self.codes[n]))
        self.front = self.enterContext(patch.object(w, "frontend", return_value=0))
        self.run = self.enterContext(patch.object(w, "run", return_value=Mock(returncode=0)))
        self.enterContext(patch.object(w, "OPS", self.root))
        self.enterContext(patch.object(w, "STATE", self.root / "state.json"))

    def tick(self, *times):
        for t in times:
            w.tick(self.state, 10000 + t)
            self.state = json.loads(w.STATE.read_text())

    def test_normal_and_dependency_failures_never_restart(self):
        self.info[APP]["health"] = "unhealthy"
        for response in (200, 404, 500, 503, None):
            self.codes[APP] = response
            self.tick(0, 60, 120, 180)
        self.run.assert_not_called()
        self.assertNotIn("pending", self.state)

    def test_frozen_proxy_cooldown_persists_after_failed_restart(self):
        self.codes[PROXY] = 0
        self.tick(0, 60, 120, 179)
        self.run.assert_not_called()
        self.run.return_value.returncode = 1
        self.tick(180)
        self.run.assert_called_once_with("docker", "restart", "--time", "5", PROXY+"-id", timeout=9)
        self.assertIn("recovery failed", str(self.state["pending"]))
        self.tick(*range(240, 1080, 60))
        self.assertEqual(self.run.call_count, 1)
        self.tick(1080)
        self.assertEqual(self.run.call_count, 2)

    def test_app_requires_docker_unhealthy_and_gateway_failure(self):
        self.codes[APP] = 0
        self.front.return_value = 502
        self.tick(0, 60, 120, 180)
        self.run.assert_not_called()
        self.info[APP]["health"] = "unhealthy"
        self.tick(240, 300, 360)
        self.run.assert_not_called()
        self.tick(420)
        self.run.assert_called_once_with("docker", "restart", "--time", "5", APP+"-id", timeout=9)
        self.assertIn("watchdog restart", str(self.state["pending"]))

    def test_both_down_or_frontend_answering_inhibits_restart(self):
        self.codes[PROXY] = self.codes[APP] = 0
        self.tick(0, 60, 120, 180)
        self.codes[APP] = 200
        for t, value in enumerate((200, 503, None), 4):
            self.front.return_value = value
            self.tick(t*60)
        self.run.assert_not_called()
        self.assertIn("withheld", str(self.state["pending"]))

    def test_network_namespace_must_also_fail(self):
        self.probe.side_effect = lambda n, i, inside=False: 404 if inside or n == APP else 0
        self.tick(0, 60, 120, 180)
        self.run.assert_not_called()

    def test_single_frontend_success_restarts_confirmation_window(self):
        self.codes[PROXY] = 0
        self.tick(0, 60, 120)
        self.front.return_value = 200
        self.tick(180)
        self.front.return_value = 0
        self.tick(240, 300, 360)
        self.run.assert_not_called()
        self.tick(420)
        self.run.assert_called_once()

    def test_final_probe_recovers(self):
        self.codes[PROXY] = 0
        self.tick(0, 60, 120)
        def recover():
            self.codes[PROXY] = 308
            return True
        with patch.object(w, "confirmed", side_effect=lambda *args: recover()):
            self.tick(180)
        self.run.assert_not_called()

    def test_replaced_between_probes(self):
        self.codes[PROXY] = 0
        self.tick(0, 60, 120)
        def replace(*args):
            self.info[PROXY]["id"] = "replacement"
            return True
        with patch.object(w, "confirmed", side_effect=replace):
            self.tick(180, 240)
        self.run.assert_not_called()

    def test_gap_restart_and_success_reset_streak(self):
        self.codes[PROXY] = 0
        self.tick(0, 60, 120, 240, 300, 360)
        self.info[PROXY]["started"] = "two"
        self.tick(420, 480, 540)
        self.codes[PROXY] = 308
        self.tick(600)
        self.codes[PROXY] = 0
        self.tick(660, 720, 780)
        self.run.assert_not_called()

    def test_only_abnormal_proxy_exit_starts(self):
        for status, code in (("exited", 0), ("restarting", 137), ("paused", 0)):
            self.info[PROXY].update(status=status, code=code)
            self.codes[PROXY] = None
            self.tick(0)
        self.info[APP].update(status="exited", code=137)
        self.tick(60)
        self.run.assert_not_called()
        self.info[PROXY].update(status="exited", code=137, oom=True)
        self.tick(120, 180)
        self.run.assert_called_once_with("docker", "start", PROXY+"-id", timeout=9)
        self.assertIn("OOM", str(self.state["pending"]))

    def test_manual_stop_preserved(self):
        self.info[PROXY].update(status="exited", code=137)
        self.events.return_value = {PROXY+"-id": {"stop", "die"}}
        self.tick(0)
        self.events.return_value = {}
        self.tick(60)
        self.run.assert_not_called()
        self.assertNotIn("pending", self.state)

    def test_alert_on_oom_crash_and_restart_counter_without_restarting(self):
        self.tick(0)
        self.events.return_value = {APP+"-id": {"oom", "die"}, PROXY+"-id": {"die"}}
        self.tick(60)
        self.assertEqual(len(self.state.pop("pending")), 2)
        self.events.return_value = {}
        self.info[APP]["restarts"] += 2
        self.tick(120)
        self.assertIn("+2", str(self.state.pop("pending")))
        self.tick(180)
        self.assertNotIn("pending", self.state)
        self.run.assert_not_called()

    def test_notification_retry(self):
        helper = Mock()
        helper.notify.side_effect = [OSError(), False, None]
        with patch.dict(sys.modules, operational_alerts=helper):
            w.report(self.state, APP, "Docker OOM kill")
            for _ in range(2):
                w.deliver(self.state)
                self.assertIn("pending", self.state)
            w.deliver(self.state)
            self.assertNotIn("pending", self.state)

    def test_lock_skips_all_docker_calls_and_resets_streak(self):
        (self.root / "application-build.lock").touch()
        w.save({APP: {"since": 5, "last": 3}})
        fake = Mock(LOCK_EX=2, LOCK_NB=4)
        fake.flock.side_effect = BlockingIOError()
        with patch.dict(sys.modules, fcntl=fake), patch.object(sys, "argv", ["watchdog"]), patch.object(w.os, "umask"):
            w.main()
        self.inspect.assert_not_called()
        self.events.assert_not_called()
        self.assertEqual(json.loads(w.STATE.read_text())[APP], {"last": 3})

    def test_check_never_writes_or_restarts(self):
        self.info[PROXY].update(status="exited", code=137)
        w.tick({}, 10000, check=True)
        self.run.assert_not_called()
        self.assertFalse(w.STATE.exists())


class CommandTests(unittest.TestCase):
    def test_curl_classification(self):
        for code, output, expected in [(7,"000",0), (28,"000",0), (28,"200",None),
                                        (35,"000",None), (0,"503",503), (0,"404",404)]:
            with patch.object(w, "run", return_value=subprocess.CompletedProcess([], code, output)):
                self.assertEqual(w.http("http://test.invalid"), expected)

    def test_docker_events(self):
        with patch.object(w, "run", return_value=Mock(returncode=0, stdout="a oom\na die 137\nb die 0\nc stop\n")):
            self.assertEqual(w.events(1, 100), {"a":{"oom","die"}, "c":{"stop"}})
