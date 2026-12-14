"""并发加冕：同一账号同时提交两次，只能有一次成功。"""

import json
import os
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from http.cookies import SimpleCookie
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TEMP = tempfile.TemporaryDirectory(prefix="huiguan-honor-concurrent-")
sys.path.insert(0, str(ROOT / "services" / "platform"))
from testing_storage import configure  # noqa: E402

configure(TEMP.name)
os.environ["HX_SSO_SECRET"] = "test-only-honor-concurrent"
sys.path.insert(0, str(ROOT / "apps" / "huiguan"))
import server_huiguan as huiguan  # noqa: E402
from legal_consent import CURRENT_VERSION as LEGAL_VERSION  # noqa: E402


class Server(ThreadingHTTPServer):
    request_queue_size = 128


class Quiet(huiguan.Handler):
    def log_message(self, *_):
        pass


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


class HonorClaimConcurrencyTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        huiguan.init_user_db()
        cls.httpd = Server(("127.0.0.1", 0), Quiet)
        threading.Thread(target=cls.httpd.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.httpd.server_port}"
        cls.owner = Client(cls.base)
        status, result = cls.owner.call("/api/register", {
            "legal_version": LEGAL_VERSION,
            "username": "yaowang_race",
            "password": "test-password-123",
            "nickname": "yaowang_race",
            "email": "yaowang_race@example.com",
        })
        assert status == 200, result

    @classmethod
    def tearDownClass(cls):
        cls.httpd.shutdown()
        cls.httpd.server_close()
        TEMP.cleanup()

    def test_two_simultaneous_first_claims_have_one_winner(self):
        original = huiguan.Handler._get_honor
        first_read = threading.Event()
        second_read = threading.Event()
        release = threading.Event()
        count_lock = threading.Lock()
        calls = 0

        def delayed_get_honor(self, ident):
            nonlocal calls
            result = original(self, ident)
            with count_lock:
                calls += 1
                order = calls
            if order == 1:
                first_read.set()
                release.wait(5)
            elif order == 2:
                second_read.set()
            return result

        huiguan.Handler._get_honor = delayed_get_honor
        self.addCleanup(setattr, huiguan.Handler, "_get_honor", original)

        first = Client(self.base)
        first.session = self.owner.session
        second = Client(self.base)
        second.session = self.owner.session

        first_body = {"honor": "yaowang", "alias": "甲王", "reason": "甲" + "理" * 60}
        second_body = {"honor": "yaowang", "alias": "乙王", "reason": "乙" + "理" * 60}

        with ThreadPoolExecutor(max_workers=2) as pool:
            first_future = pool.submit(first.call, "/api/honor/claim", first_body)
            self.assertTrue(first_read.wait(2), "第一个请求没有进入身份检查")
            second_future = pool.submit(second.call, "/api/honor/claim", second_body)
            # 没有锁时，第二个请求会在这里读到“还不是妖王”；有锁时它只能等待。
            second_read.wait(1)
            release.set()
            first_result = first_future.result(timeout=10)
            second_result = second_future.result(timeout=10)

        self.assertEqual(sorted((first_result[0], second_result[0])), [200, 409],
                         (first_result, second_result))
        winner = first_body if first_result[0] == 200 else second_body
        with closing(huiguan.db()) as conn:
            row = conn.execute(
                "SELECT honor_kind, honor_alias, honor_reason FROM local_users WHERE username=?",
                ("yaowang_race",)).fetchone()
            pending = conn.execute(
                "SELECT COUNT(*) FROM honor_requests WHERE kind='local' AND uid="
                "(SELECT uid FROM local_users WHERE username=?) AND status='pending'",
                ("yaowang_race",)).fetchone()[0]
        self.assertEqual(row["honor_kind"], "yaowang")
        self.assertEqual(row["honor_alias"], winner["alias"])
        self.assertEqual(row["honor_reason"], winner["reason"])
        self.assertEqual(pending, 0)


if __name__ == "__main__":
    unittest.main()
