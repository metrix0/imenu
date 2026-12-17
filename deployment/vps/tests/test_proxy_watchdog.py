import os
import pathlib
import subprocess
import tempfile
import unittest

SCRIPT = pathlib.Path(__file__).resolve().parents[1] / "proxy-watchdog.sh"

class ProxyWatchdogTests(unittest.TestCase):
    def test_only_abnormal_exit_restarts_proxy(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            script = root / "watchdog.sh"
            script.write_text(SCRIPT.read_text().replace("/opt/imenu-migration/ops/application-build.lock", str(root / "lock")))
            docker = root / "docker"
            docker.write_text('#!/bin/sh\nif [ "$1" = inspect ]; then printf "%s\\n" "$STATE"; else printf "%s\\n" "$*" >> "$CALLS"; fi\n')
            docker.chmod(0o700)
            calls = root / "calls"
            for state in ("running 0", "exited 0", "restarting 137", "exited 137"):
                subprocess.run(["bash", str(script)], check=True, env={**os.environ, "PATH": str(root) + ":" + os.environ["PATH"], "STATE": state, "CALLS": str(calls)})
            self.assertEqual(calls.read_text(), "start imenu-stage-proxy\n")
