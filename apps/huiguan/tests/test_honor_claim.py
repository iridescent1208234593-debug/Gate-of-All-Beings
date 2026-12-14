"""妖王加冕：已是妖王后不得再次加冕并覆盖原别称与理由。"""

import json
import os
import socket
import sqlite3
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from contextlib import closing
from http.cookies import SimpleCookie
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "services" / "platform"))
from legal_consent import CURRENT_VERSION as LEGAL_VERSION  # noqa: E402

HUIGUAN = Path(__file__).resolve().parents[1]
LAUNCH = r'''
import http.server
import sys
from pathlib import Path
sys.path.insert(0, sys.argv[1])
sys.path.insert(0, str(Path(sys.argv[1]).parents[1] / "services" / "platform"))
from storage_paths import initialize_storage
initialize_storage()
import server_huiguan as s
s.init_user_db()
http.server.ThreadingHTTPServer(("127.0.0.1", int(sys.argv[2])), s.Handler).serve_forever()
'''


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class Client:
    def __init__(self, base):
        self.base = base
        self.session = ""

    def call(self, path, body=None):
        data = None if body is None else json.dumps(body, ensure_ascii=False).encode()
        headers = {"Content-Type": "application/json"}
        if self.session:
            headers["Cookie"] = "session=" + self.session
        request = urllib.request.Request(self.base + path, data=data, headers=headers)
        try:
            with urllib.request.urlopen(request, timeout=10) as response:
                cookie = SimpleCookie()
                for header in response.headers.get_all("Set-Cookie") or []:
                    cookie.load(header)
                if "session" in cookie:
                    self.session = cookie["session"].value
                return response.status, json.loads(response.read() or b"{}")
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"{}")


class HonorClaimTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.TemporaryDirectory()
        cls.base_path = Path(cls.root.name)
        port = free_port()
        env = dict(os.environ, IRIDESCENTLY_STORAGE_ROOT=cls.root.name,
                   IRIDESCENTLY_ENVIRONMENT="test", HX_SSO_SECRET="test-only-secret",
                   PYTHONDONTWRITEBYTECODE="1")
        for key in ("DATA", "ASSETS", "CACHE", "RELEASE", "BACKUP", "PROJECT"):
            env.pop(f"IRIDESCENTLY_{key}_ROOT", None)
        cls.proc = subprocess.Popen([sys.executable, "-c", LAUNCH, str(HUIGUAN), str(port)], env=env,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        cls.base = f"http://127.0.0.1:{port}"
        for _ in range(100):
            try:
                urllib.request.urlopen(cls.base + "/api/fan/list", timeout=1).close()
                break
            except OSError:
                if cls.proc.poll() is not None:
                    raise RuntimeError("test server exited before becoming ready")
                time.sleep(0.1)
        else:
            raise RuntimeError("test server did not become ready")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        cls.proc.wait(timeout=10)
        cls.root.cleanup()

    def client_for(self, username):
        client = Client(self.base)
        status, result = client.call("/api/register", {
            "legal_version": LEGAL_VERSION,
            "username": username,
            "password": "test-password-123",
            "nickname": username,
            "email": f"{username}@example.com",
        })
        self.assertEqual(status, 200, result)
        return client

    def test_repeat_yaowang_claim_keeps_original_title(self):
        client = self.client_for("yaowang_repeat")
        old_reason = "旧" + "理" * 60
        new_reason = "新" + "理" * 60

        status, result = client.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "旧别称", "reason": old_reason,
        })
        self.assertEqual(status, 200, result)
        self.assertEqual(result.get("status"), "approved")
        self.assertEqual(result.get("alias"), "旧别称")

        status, result = client.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "新别称", "reason": new_reason,
        })
        self.assertEqual(status, 409, result)
        self.assertIn("已经是妖王", result.get("error", ""))

        status, user = client.call("/api/user")
        self.assertEqual(status, 200, user)
        self.assertEqual(user.get("honor_kind"), "yaowang")
        self.assertEqual(user.get("honor_alias"), "旧别称")
        self.assertFalse(user.get("honor_pending"))

        db_path = self.base_path / "test" / "data" / "huiguan" / "users.db"
        with closing(sqlite3.connect(str(db_path), timeout=10)) as conn:
            row = conn.execute(
                "SELECT honor_kind, honor_alias, honor_reason FROM local_users WHERE username=?",
                ("yaowang_repeat",)).fetchone()
            pending = conn.execute(
                "SELECT COUNT(*) FROM honor_requests WHERE uid=? AND status='pending'",
                (str(user.get("user_id")),)).fetchone()[0]
            audit = conn.execute(
                "SELECT request_type, status, old_alias, old_reason, reviewed_by_kind, reviewed_by_uid "
                "FROM honor_requests WHERE uid=? ORDER BY id DESC LIMIT 1",
                (str(user.get("user_id")),)).fetchone()
        self.assertEqual(row, ("yaowang", "旧别称", old_reason))
        self.assertEqual(pending, 0)
        self.assertEqual(audit, ("claim", "approved", "", "", "", ""))

    def test_short_reason_still_enters_manual_review(self):
        client = self.client_for("yaowang_pending")
        status, result = client.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "待审别称", "reason": "短" * 10,
        })
        self.assertEqual(status, 200, result)
        self.assertEqual(result.get("status"), "pending")
        status, user = client.call("/api/user")
        self.assertEqual(status, 200, user)
        self.assertTrue(user.get("honor_pending"))


if __name__ == "__main__":
    unittest.main()
