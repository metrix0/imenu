import io
import json
import pathlib
import runpy
import unittest
from contextlib import redirect_stdout
from types import SimpleNamespace
from unittest.mock import MagicMock, patch


MONITOR = pathlib.Path(__file__).resolve().parents[1] / "monitor.py"
CONTAINER = "imenu-stage-app"


class ContainerMemoryMonitorTests(unittest.TestCase):
    def sample(self, current, previous, missing=()):
        files = {
            "health.json": json.dumps(previous),
            "meminfo": "MemAvailable: 500 kB\nMemTotal: 1000 kB\nSwapTotal: 0 kB\n",
            "stat": "cpu 100 0 50 200 0 0 0 0\n",
            "cgroup": "0::/test-cgroup\n",
            "memory.current": str(current),
            "memory.stat": "anon 1500\nfile 7000\ninactive_file 6000\nkernel 500\nsock 0\n",
            "memory.events": "low 0\nmax 10\noom 1\noom_kill 1\noom_group_kill 0\n",
        }

        def read(path):
            if path.name in missing or path.name not in files:
                raise FileNotFoundError(path)
            return files[path.name]

        def run(command, **_kwargs):
            output = f"{CONTAINER}|Up\n" if command[:2] == ["docker", "ps"] else "success"
            return SimpleNamespace(stdout=output, returncode=0)

        docker_inspect = json.dumps([{
            "NetworkSettings": {"Networks": {"imenu-stage_default": {"IPAddress": "127.0.0.1"}}},
        }])
        operations = SimpleNamespace(
            inspect=MagicMock(return_value={}),
            sustained_resource_alerts=MagicMock(return_value=([], {})),
        )
        response = MagicMock()
        response.__enter__.return_value.status = 200
        output = io.StringIO()
        with (
            patch("pathlib.Path.read_text", autospec=True, side_effect=read) as reads,
            patch("pathlib.Path.exists", return_value=False),
            patch("pathlib.Path.write_text"),
            patch("pathlib.Path.replace"),
            patch("subprocess.run", side_effect=run),
            patch("subprocess.check_output", side_effect=[docker_inspect, f"/{CONTAINER}|123|10000\n"]),
            patch("urllib.request.urlopen", return_value=response),
            patch("shutil.disk_usage", return_value=SimpleNamespace(used=20, free=80)),
            patch.dict("sys.modules", {"operational_alerts": operations}),
            redirect_stdout(output),
        ):
            result = runpy.run_path(str(MONITOR), run_name="__main__")["result"]

        events = [
            record for line in output.getvalue().splitlines()
            if (record := json.loads(line)).get("event") == "container_memory_threshold_transition"
        ]
        samples = [call.args[0].name for call in reads.call_args_list]
        return result, events, samples

    def test_logs_only_threshold_crossings_and_recoveries(self):
        previous = {}
        for current, entered, recovered in (
            (7999, [], []),
            (8000, [80], []),
            (8999, [], []),
            (9000, [90], []),
            (9200, [], []),
            (8700, [], [90]),
            (7900, [], [80]),
        ):
            with self.subTest(current=current):
                previous, events, samples = self.sample(current, previous)
                self.assertEqual(len(events), int(bool(entered or recovered)))
                if events:
                    self.assertEqual(events[0]["entered_percent"], entered)
                    self.assertEqual(events[0]["recovered_percent"], recovered)
                    self.assertEqual(samples.count("memory.stat"), 1)
                    self.assertEqual(samples.count("memory.events"), 1)
                else:
                    self.assertNotIn("memory.stat", samples)
                    self.assertNotIn("memory.events", samples)

    def test_records_one_breakdown_when_both_thresholds_are_crossed(self):
        result, events, _ = self.sample(9050, {})
        event, = events
        self.assertEqual(event["entered_percent"], [80, 90])
        self.assertEqual(event["container"], CONTAINER)
        self.assertEqual(event["current_bytes"], 9050)
        self.assertEqual(event["limit_bytes"], 10000)
        self.assertEqual(event["memory_stat_bytes"], {
            "anon": 1500, "file": 7000, "inactive_file": 6000, "kernel": 500,
        })
        self.assertEqual(event["memory_events"], {"max": 10, "oom": 1, "oom_kill": 1, "oom_group_kill": 0})
        self.assertIn(f"container-memory-over-80-percent:{CONTAINER}", result["alerts"])
        self.assertIn(f"container-memory-over-90-percent:{CONTAINER}", result["alerts"])

    def test_keeps_alert_if_optional_counters_are_unavailable(self):
        result, events, _ = self.sample(9050, {}, missing=("memory.stat",))
        event, = events
        self.assertIsNone(event["memory_stat_bytes"])
        self.assertEqual(event["memory_events"]["oom_kill"], 1)
        self.assertIn(f"container-memory-over-90-percent:{CONTAINER}", result["alerts"])

    def test_missing_current_usage_does_not_report_recovery(self):
        previous, _, _ = self.sample(9100, {})
        _, events, samples = self.sample(0, previous, missing=("memory.current",))
        self.assertEqual(events, [])
        self.assertNotIn("memory.stat", samples)
        self.assertNotIn("memory.events", samples)
