"""Registration must honour the same nickname-uniqueness rule as /api/rename.

The nickname is the identity other members see (fan-art, comments, member and position rosters),
and the rename endpoint — with the claim in the registration UI — promises it is unique site-wide.
Registration is the other entry point to the same identity, so it must refuse a nickname that a
local or USSO account already shows. This test fails against the audited code (200, duplicate
nickname) and passes after the fix (400 nickname_taken, one row).
"""

import json
import os
import sqlite3
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "services" / "platform"))
from legal_consent import CURRENT_VERSION as LEGAL_VERSION  # noqa: E402

HUIGUAN = Path(__file__).resolve().parents[1]
LAUNCH = r'''
import sys, http.server
sys.path.insert(0, sys.argv[1])
sys.path.insert(0, str(__import__("pathlib").Path(sys.argv[1]).parents[1] / "services" / "platform"))
from storage_paths import initialize_storage; initialize_storage(); import server_huiguan as s
s.init_user_db()
http.server.ThreadingHTTPServer(('127.0.0.1', int(sys.argv[2])), s.Handler).serve_forever()
'''


def free_port():
    with socket.socket() as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


class RegisterNicknameUniqueTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.TemporaryDirectory()
        (Path(cls.root.name) / "apps" / "huiguan").mkdir(parents=True)
        port = free_port()
        env = dict(os.environ, IRIDESCENTLY_STORAGE_ROOT=cls.root.name,
                   IRIDESCENTLY_ENVIRONMENT="test", HX_SSO_SECRET="test-only-secret")
        for key in ("DATA", "ASSETS", "CACHE", "RELEASE", "BACKUP", "PROJECT"):
            env.pop(f"IRIDESCENTLY_{key}_ROOT", None)
        env.pop("TURNSTILE_SECRET_KEY", None)
        cls.proc = subprocess.Popen([sys.executable, "-c", LAUNCH, str(HUIGUAN), str(port)], env=env,
                                    stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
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
        detail = ""
        try:
            _, stderr = cls.proc.communicate(timeout=5)
            detail = (stderr or b"").decode("utf-8", "replace").strip()
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        raise RuntimeError(f"服务启动失败：{detail or '无 stderr 输出'}")

    @classmethod
    def tearDownClass(cls):
        cls.proc.terminate()
        try:
            cls.proc.wait(10)
        except subprocess.TimeoutExpired:
            cls.proc.kill()
        cls.proc.communicate(timeout=5)
        cls.root.cleanup()

    def register(self, username, nickname=None, email=None):
        body = {"legal_version": LEGAL_VERSION, "username": username, "password": "register-password-123",
                "email": email or username + "@example.test"}
        if nickname is not None:
            body["nickname"] = nickname
        request = urllib.request.Request(self.base + "/api/register", data=json.dumps(body).encode(),
                                         headers={"Content-Type": "application/json"})
        try:
            with urllib.request.urlopen(request, timeout=30) as response:
                return response.status, json.loads(response.read() or b"{}")
        except urllib.error.HTTPError as error:
            with error:
                return error.code, json.loads(error.read() or b"{}")

    def users_db(self):
        found = sorted(Path(self.root.name).rglob("users.db"))
        self.assertTrue(found, "临时数据根下没有找到 users.db")
        return found[0]

    def test_a_duplicate_nickname_is_refused_and_nothing_is_created(self):
        # 受害者先注册，占住一个别人会看到的显示名。
        status, body = self.register("nick_victim", nickname="会馆管理员")
        self.assertEqual(status, 200, body)

        # 冒充者用同名昵称开户：身份显示名不能重复，注册必须拒绝。
        status, body = self.register("nick_impostor", nickname="会馆管理员")
        self.assertEqual(status, 400, body)
        self.assertEqual(body.get("code"), "nickname_taken", body)
        self.assertEqual(body.get("field"), "nickname", body)

        conn = sqlite3.connect(self.users_db())
        try:
            rows = conn.execute("SELECT username FROM local_users WHERE nickname='会馆管理员'").fetchall()
        finally:
            conn.close()
        self.assertEqual([row[0] for row in rows], ["nick_victim"], rows)

    def test_distinct_and_empty_nicknames_still_register(self):
        self.assertEqual(self.register("nick_be")[0], 200)
        self.assertEqual(self.register("nick_ce", nickname="另一个名字")[0], 200)
        self.assertEqual(self.register("nick_de", nickname="")[0], 200)
        # 空昵称不是"占用"：第三个同样留空的账号照样能开。
        self.assertEqual(self.register("nick_ee", nickname="")[0], 200)

    def test_a_usso_nickname_is_refused_too(self):
        conn = sqlite3.connect(self.users_db())
        try:
            conn.execute("INSERT OR REPLACE INTO users (user_id, nickname) VALUES ('137', '既有统一登录用户')")
            conn.commit()
        finally:
            conn.close()
        status, body = self.register("nick_usso", nickname="既有统一登录用户")
        self.assertEqual(status, 400, body)
        self.assertEqual(body.get("code"), "nickname_taken", body)


if __name__ == "__main__":
    unittest.main()
