"""Gate account lookup/login: username probe and password login against a throwaway users.db."""
import hashlib
import importlib.util
import os
from pathlib import Path
import sqlite3
import sys
import tempfile
import threading
import unittest
from unittest.mock import patch
from http.server import ThreadingHTTPServer
from urllib.error import HTTPError
from urllib.request import Request, urlopen

PROJECT = Path(__file__).resolve().parents[3]
SOURCE = Path(__file__).resolve().parents[1] / "server.py"
PASSWORD = "correct horse battery"


def hash_password(password: str) -> str:
    salt = b"0123456789abcdef"
    digest = hashlib.scrypt(password.encode("utf-8"), salt=salt, n=16384, r=8, p=1, dklen=32)
    return f"scrypt${salt.hex()}${digest.hex()}"


class GateAccountLoginTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temporary = tempfile.TemporaryDirectory(prefix="gate-account-login-")
        cls.addClassCleanup(cls.temporary.cleanup)
        root = Path(cls.temporary.name)
        (root / "apps" / "cards").mkdir(parents=True)
        cls.environment = patch.dict(os.environ, {
            "IRIDESCENTLY_PROJECT_ROOT": str(PROJECT),
            "IRIDESCENTLY_STORAGE_ROOT": str(root),
            "IRIDESCENTLY_ENVIRONMENT": "test",
            "HX_SSO_SECRET": "test-only-not-a-production-secret",
        })
        cls.environment.start()
        cls.addClassCleanup(cls.environment.stop)
        sys.path.insert(0, str(PROJECT / "services" / "platform"))
        from testing_storage import configure
        configure(root)
        spec = importlib.util.spec_from_file_location("gate_account_login_test_server", SOURCE)
        cls.module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(cls.module)

        cls.db = root / "users.db"
        conn = sqlite3.connect(cls.db)
        with conn:
            conn.execute("CREATE TABLE local_users (uid TEXT, username TEXT, nickname TEXT, status TEXT, pass_hash TEXT)")
            conn.execute("CREATE TABLE users (user_id TEXT, nickname TEXT, email TEXT)")
            conn.execute("CREATE TABLE account_emails (kind TEXT, uid TEXT, email_norm TEXT)")
            conn.execute("CREATE TABLE usso_passwords (user_id TEXT, pass_hash TEXT)")
            conn.execute("INSERT INTO local_users VALUES ('a1', 'lin', '林', 'active', ?)", (hash_password(PASSWORD),))
            conn.execute("INSERT INTO local_users VALUES ('b2', 'locked', '', 'banned', ?)", (hash_password(PASSWORD),))
            conn.execute("INSERT INTO users VALUES ('c3', '阿岚', 'alan@example.com')")
            conn.execute("INSERT INTO usso_passwords VALUES ('c3', ?)", (hash_password(PASSWORD),))
        conn.close()
        cls.patch = patch.object(cls.module, "ACCOUNT_DB", str(cls.db))
        cls.patch.start()
        cls.addClassCleanup(cls.patch.stop)

    def setUp(self):
        module = self.module

        class QuietHandler(module.OAuthHandler):
            def log_message(self, *_args):
                pass

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), QuietHandler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_port}"
        self.addCleanup(self.stop_server)

    def stop_server(self):
        self.server.shutdown()
        self.server.server_close()
        self.thread.join(timeout=2)

    def post(self, path, payload):
        body = __import__("json").dumps(payload).encode("utf-8")
        request = Request(self.base + path, data=body, headers={"Content-Type": "application/json"})
        try:
            with urlopen(request) as response:
                return response.status, __import__("json").loads(response.read()), response.headers
        except HTTPError as error:
            try:
                return error.code, __import__("json").loads(error.read()), error.headers
            finally:
                error.close()

    def test_lookup_matches_local_and_unique_usso(self):
        module = self.module
        self.assertEqual(module.find_login_account("lin")["uid"], "a1")
        self.assertEqual(module.find_login_account("阿岚")["kind"], "usso")
        self.assertIsNone(module.find_login_account("nobody"))

    def test_login_sets_sso_cookie_and_rejects_bad_password(self):
        status, data, _ = self.post("/api/gate/account", {"username": "lin"})
        self.assertEqual((status, data["exists"]), (200, True))

        status, data, _ = self.post("/api/gate/login", {"username": "lin", "password": "wrong"})
        self.assertEqual(status, 401)
        self.assertIn("密码", data["error"])

        status, data, headers = self.post("/api/gate/login", {"username": "lin", "password": PASSWORD})
        self.assertEqual((status, data["ok"]), (200, True))
        self.assertIn("hx_sso=", headers.get("Set-Cookie", ""))

        status, _, _ = self.post("/api/gate/login", {"username": "locked", "password": PASSWORD})
        self.assertEqual(status, 403)


if __name__ == "__main__":
    unittest.main()
