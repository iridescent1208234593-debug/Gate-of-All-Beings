"""Request lines must not write one-time credentials to the service log.

The shared base handler redacts token/code/state/session/password query values before a request
line reaches stdout or journald (services/platform/base_static.py: LOGGED_SECRET, and
docs/security/logging-baseline.md forbids logging tokens and full sensitive query strings).
apps/huiguan's Handler overrides log_message and used to print the raw line, so a hx_sso token
handed to /api/sso/role-theme — a seven-day identity credential — landed in the process log.

This test fails against the audited code (the token appears verbatim) and passes after the fix
(the value is replaced, the line is still logged, and ordinary query values stay readable).
"""

import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

HUIGUAN = Path(__file__).resolve().parents[1]
LAUNCH = r'''
import sys, http.server
sys.path.insert(0, sys.argv[1])
sys.path.insert(0, str(__import__("pathlib").Path(sys.argv[1]).parents[1] / "services" / "platform"))
from storage_paths import initialize_storage; initialize_storage(); import server_huiguan as s
s.init_user_db()
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[2])), s.Handler).serve_forever()
'''

SECRET = "AUDIT-TOKEN-0123456789abcdefghijklmnop"
OAUTH_CODE = "AUDIT-CODE-9876543210"


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class LogSecretRedactionTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.TemporaryDirectory()
        (Path(cls.root.name) / "apps" / "huiguan").mkdir(parents=True)
        cls.log_path = Path(cls.root.name) / "stdout.log"
        cls.log = cls.log_path.open("wb")
        port = free_port()
        env = dict(os.environ, IRIDESCENTLY_STORAGE_ROOT=cls.root.name,
                   IRIDESCENTLY_ENVIRONMENT="test", HX_SSO_SECRET="test-only-secret")
        for key in ("DATA", "ASSETS", "CACHE", "RELEASE", "BACKUP", "PROJECT"):
            env.pop(f"IRIDESCENTLY_{key}_ROOT", None)
        cls.proc = subprocess.Popen([sys.executable, "-c", LAUNCH, str(HUIGUAN), str(port)], env=env,
                                    stdout=cls.log, stderr=subprocess.DEVNULL)
        cls.base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            if cls.proc.poll() is not None:
                break
            try:
                urllib.request.urlopen(cls.base + "/api/fan/list", timeout=1).close()
                return
            except OSError:
                time.sleep(0.1)
        cls._raise_startup_failure()

    @classmethod
    def _raise_startup_failure(cls):
        if cls.proc.poll() is None:
            cls.proc.terminate()
        cls.log.close()
        raise RuntimeError("服务启动失败：见 stdout.log")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(10)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        cls.proc.communicate(timeout=5)
        cls.log.close()
        cls.root.cleanup()

    def get(self, path):
        try:
            with urllib.request.urlopen(self.base + path, timeout=10) as response:
                return response.status
        except urllib.error.HTTPError as error:
            with error:
                return error.code

    def log_text(self, *needles):
        """等到日志里出现这些标记（或超时），再返回全文。"""
        self.log.flush()
        deadline = time.time() + 5
        text = ""
        while time.time() < deadline:
            text = self.log_path.read_text(encoding="utf-8", errors="replace")
            if needles and all(needle in text for needle in needles):
                return text
            time.sleep(0.05)
        return text

    def test_credentials_in_the_query_are_redacted(self):
        self.assertEqual(self.get("/api/sso/role-theme?token=" + SECRET), 401)
        # USSO 登录关闭时该入口回 410；日志脱敏与业务结果无关。
        self.assertIn(self.get("/api/callback?code=" + OAUTH_CODE + "&state=" + SECRET), (400, 410))
        text = self.log_text("token=[redacted]", "/api/callback")

        self.assertIn("role-theme", text, "请求行本身要照常记录，只是值要脱敏")
        self.assertNotIn(SECRET, text, "查询串里的 token 不能原样进日志")
        self.assertNotIn(OAUTH_CODE, text, "查询串里的 OAuth code 不能原样进日志")
        self.assertIn("token=[redacted]", text)
        self.assertIn("code=[redacted]", text)

    def test_ordinary_query_values_are_kept_readable(self):
        self.get("/api/fan/list?page=2&limit=3")
        text = self.log_text("/api/fan/list?page=2&limit=3")
        self.assertIn("/api/fan/list?page=2&limit=3", text)


if __name__ == "__main__":
    unittest.main()
