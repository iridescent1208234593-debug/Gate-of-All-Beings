"""妖王改名：必须经馆长审核，旧值保留，审核人可追溯。"""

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


class HonorRenameTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.root = tempfile.TemporaryDirectory()
        cls.base_path = Path(cls.root.name)
        cls.db_path = cls.base_path / "test" / "data" / "huiguan" / "users.db"
        cls.db_path.parent.mkdir(parents=True, exist_ok=True)
        # 先造旧版表，确认启动时会补列且不丢历史申请。
        with closing(sqlite3.connect(str(cls.db_path), timeout=10)) as conn:
            conn.execute("""
                CREATE TABLE honor_requests (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    kind TEXT NOT NULL,
                    uid TEXT NOT NULL,
                    name TEXT DEFAULT '',
                    honor_kind TEXT NOT NULL,
                    alias TEXT DEFAULT '',
                    reason TEXT DEFAULT '',
                    status TEXT DEFAULT 'pending',
                    created_at TEXT
                )
            """)
            conn.execute(
                "INSERT INTO honor_requests (kind, uid, name, honor_kind, alias, reason, status, created_at) "
                "VALUES ('local', 'legacy', '历史申请', 'yaowang', '旧别称', '旧理由', 'approved', '2026-01-01T00:00:00+08:00')"
            )
            # 旧版留下的待审 USSO 申请：迁移后应按 claim 读取，并且仍能正常批准。
            conn.execute(
                "INSERT INTO honor_requests (kind, uid, name, honor_kind, alias, reason, status, created_at) "
                "VALUES ('usso', 'legacy-usso', '历史待审', 'yaowang', '历史待审王', '历史待审理由', "
                "'pending', '2026-01-02T00:00:00+08:00')"
            )
            conn.commit()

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

    def reviewer(self):
        # 同一个临时馆长可处理多份申请，避免测试账户总量触发注册限流。
        if not hasattr(type(self), "_reviewer"):
            type(self)._reviewer = self.client_for("honor_admin")
            self.promote_admin("honor_admin")
        return type(self)._reviewer

    def promote_admin(self, username):
        with closing(sqlite3.connect(str(self.db_path), timeout=10)) as conn:
            conn.execute("UPDATE local_users SET role='admin' WHERE username=?", (username,))
            conn.commit()

    def fetchone(self, query, params=()):
        with closing(sqlite3.connect(str(self.db_path), timeout=10)) as conn:
            return conn.execute(query, params).fetchone()

    def execute(self, query, params=()):
        with closing(sqlite3.connect(str(self.db_path), timeout=10)) as conn:
            conn.execute(query, params)
            conn.commit()

    def test_legacy_request_gets_compatible_columns(self):
        with closing(sqlite3.connect(str(self.db_path), timeout=10)) as conn:
            columns = {row[1] for row in conn.execute("PRAGMA table_info(honor_requests)")}
        self.assertTrue({"request_type", "old_alias", "old_reason", "reviewed_by_kind",
                         "reviewed_by_uid", "reviewed_at"} <= columns)
        row = self.fetchone("SELECT request_type, old_alias, old_reason FROM honor_requests WHERE uid='legacy'")
        self.assertEqual(row, ("claim", "", ""))

    def test_legacy_pending_claim_approval_for_usso(self):
        admin = self.reviewer()
        status, listing = admin.call("/api/admin/honor-requests")
        self.assertEqual(status, 200, listing)
        request = next(q for q in listing["requests"] if q["name"] == "历史待审")
        self.assertEqual(request["request_type"], "claim")
        self.assertEqual(request["old_alias"], "")
        self.assertEqual(request["old_reason"], "")

        status, result = admin.call("/api/admin/honor/decide", {"id": request["id"], "approve": True})
        self.assertEqual(status, 200, result)
        flag = self.fetchone(
            "SELECT honor_kind, honor_alias, honor_reason FROM user_flags "
            "WHERE kind='usso' AND uid='legacy-usso'")
        self.assertEqual(flag, ("yaowang", "历史待审王", "历史待审理由"))
        audit = self.fetchone(
            "SELECT status, reviewed_by_kind, reviewed_by_uid, reviewed_at FROM honor_requests WHERE id=?",
            (request["id"],))
        self.assertEqual(audit[0], "approved")
        self.assertEqual(audit[1], "local")
        self.assertTrue(audit[2])
        self.assertTrue(audit[3])

    def test_usso_rename_approval_updates_flag(self):
        self.execute(
            "INSERT INTO user_flags (kind, uid, honor_kind, honor_alias, honor_reason) "
            "VALUES ('usso', 'usso-rename', 'yaowang', '旧 USSO 王', '旧 USSO 理由') "
            "ON CONFLICT(kind, uid) DO UPDATE SET honor_kind=excluded.honor_kind, "
            "honor_alias=excluded.honor_alias, honor_reason=excluded.honor_reason")
        self.execute(
            "INSERT INTO honor_requests (kind, uid, name, honor_kind, alias, reason, status, created_at, "
            "request_type, old_alias, old_reason) VALUES "
            "('usso', 'usso-rename', 'USSO 改名', 'yaowang', '新 USSO 王', 'USSO 改名理由', "
            "'pending', '2026-01-03T00:00:00+08:00', 'rename', '旧 USSO 王', '旧 USSO 理由')")

        admin = self.reviewer()
        status, listing = admin.call("/api/admin/honor-requests")
        self.assertEqual(status, 200, listing)
        request = next(q for q in listing["requests"] if q["name"] == "USSO 改名")
        self.assertEqual(request["request_type"], "rename")
        self.assertEqual(request["old_alias"], "旧 USSO 王")
        self.assertEqual(request["alias"], "新 USSO 王")

        status, result = admin.call("/api/admin/honor/decide", {"id": request["id"], "approve": True})
        self.assertEqual(status, 200, result)
        flag = self.fetchone(
            "SELECT honor_kind, honor_alias, honor_reason FROM user_flags "
            "WHERE kind='usso' AND uid='usso-rename'")
        self.assertEqual(flag, ("yaowang", "新 USSO 王", "旧 USSO 理由"))
        audit = self.fetchone(
            "SELECT status, old_alias, old_reason, reviewed_by_kind, reviewed_by_uid, reviewed_at "
            "FROM honor_requests WHERE id=?", (request["id"],))
        self.assertEqual(audit[0], "approved")
        self.assertEqual(audit[1], "旧 USSO 王")
        self.assertEqual(audit[2], "旧 USSO 理由")
        self.assertEqual(audit[3], "local")
        self.assertTrue(audit[4])
        self.assertTrue(audit[5])

    def test_claim_approval_still_works_and_records_reviewer(self):
        owner = self.client_for("claim_pending")
        status, result = owner.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "待审王", "reason": "短" * 10,
        })
        self.assertEqual(status, 200, result)
        self.assertEqual(result.get("status"), "pending")

        admin = self.reviewer()
        _, listing = admin.call("/api/admin/honor-requests")
        request = next(q for q in listing["requests"] if q["name"] == "claim_pending")
        self.assertEqual(request["request_type"], "claim")
        status, result = admin.call("/api/admin/honor/decide", {"id": request["id"], "approve": True})
        self.assertEqual(status, 200, result)

        status, user = owner.call("/api/user")
        self.assertEqual(user.get("honor_kind"), "yaowang")
        self.assertEqual(user.get("honor_alias"), "待审王")
        self.assertFalse(user.get("honor_pending"))
        row = self.fetchone("SELECT status, reviewed_by_kind, reviewed_by_uid, reviewed_at "
                            "FROM honor_requests WHERE id=?", (request["id"],))
        self.assertEqual(row[0], "approved")
        self.assertEqual(row[1], "local")
        self.assertTrue(row[2])
        self.assertTrue(row[3])

    def test_rename_waits_for_review_and_records_both_versions(self):
        owner = self.client_for("rename_owner")
        old_reason = "旧" + "理" * 60
        status, result = owner.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "旧别称", "reason": old_reason,
        })
        self.assertEqual(status, 200, result)
        self.assertEqual(result.get("status"), "approved")

        status, result = owner.call("/api/honor/rename", {
            "alias": "新别称", "reason": "这是改名理由",
        })
        self.assertEqual(status, 200, result)
        self.assertEqual(result.get("status"), "pending")

        status, user = owner.call("/api/user")
        self.assertEqual(status, 200, user)
        self.assertEqual(user.get("honor_alias"), "旧别称")
        self.assertTrue(user.get("honor_pending"))
        self.assertEqual(user.get("honor_pending_type"), "rename")

        row = self.fetchone(
            "SELECT request_type, old_alias, old_reason, alias, reason, status FROM honor_requests "
            "WHERE kind='local' AND uid=? AND status='pending'", (str(user["user_id"]),))
        self.assertEqual(row, ("rename", "旧别称", old_reason, "新别称", "这是改名理由", "pending"))

        # 已有待审改名时，再加冕/再改名都应被拒绝。
        status, result = owner.call("/api/honor/rename", {"alias": "第三别称", "reason": "再次改名"})
        self.assertEqual(status, 409, result)
        status, result = owner.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "第三别称", "reason": "再" * 60,
        })
        self.assertEqual(status, 409, result)

        admin = self.reviewer()
        status, result = admin.call("/api/admin/honor-requests")
        self.assertEqual(status, 200, result)
        request = next(q for q in result["requests"] if q["name"] == "rename_owner")
        self.assertEqual(request["request_type"], "rename")
        self.assertEqual(request["old_alias"], "旧别称")
        self.assertEqual(request["alias"], "新别称")

        status, result = admin.call("/api/admin/honor/decide", {"id": request["id"], "approve": True})
        self.assertEqual(status, 200, result)
        status, user = owner.call("/api/user")
        self.assertEqual(user.get("honor_alias"), "新别称")
        self.assertEqual(user.get("honor_reason"), old_reason)
        self.assertFalse(user.get("honor_pending"))

        row = self.fetchone(
            "SELECT status, reviewed_by_kind, reviewed_by_uid, reviewed_at FROM honor_requests WHERE id=?",
            (request["id"],))
        self.assertEqual(row[0], "approved")
        self.assertEqual(row[1], "local")
        self.assertTrue(row[2])
        self.assertTrue(row[3])

        # 已处理申请不能再次批准。
        status, result = admin.call("/api/admin/honor/decide", {"id": request["id"], "approve": True})
        self.assertEqual(status, 404, result)

    def test_rename_rejected_keeps_original_title(self):
        owner = self.client_for("rename_reject")
        status, result = owner.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "保留别称", "reason": "保" * 60,
        })
        self.assertEqual(status, 200, result)
        status, result = owner.call("/api/honor/rename", {"alias": "被拒别称", "reason": "想改名"})
        self.assertEqual(status, 200, result)

        admin = self.reviewer()
        _, listing = admin.call("/api/admin/honor-requests")
        request = next(q for q in listing["requests"] if q["name"] == "rename_reject")
        status, result = admin.call("/api/admin/honor/decide", {"id": request["id"], "approve": False})
        self.assertEqual(status, 200, result)

        status, user = owner.call("/api/user")
        self.assertEqual(user.get("honor_alias"), "保留别称")
        self.assertFalse(user.get("honor_pending"))
        row = self.fetchone("SELECT status, reviewed_by_uid, reviewed_at FROM honor_requests WHERE id=?",
                            (request["id"],))
        self.assertEqual(row[0], "rejected")
        self.assertTrue(row[1])
        self.assertTrue(row[2])

    def test_claim_cannot_replace_yaowang_or_approve_stale_claim(self):
        owner = self.client_for("title_owner")
        reason = "加冕" * 30
        status, data = owner.call("/api/honor/claim", {
            "honor": "yaowang", "alias": "青山", "reason": reason,
        })
        self.assertEqual(status, 200, data)
        status, data = owner.call("/api/honor/claim", {"honor": "elder_honor"})
        self.assertEqual(status, 409, data)
        _, user = owner.call("/api/user")
        uid = str(user["user_id"])
        # 旧版本可能留有已加冕者的待审加冕申请。它仍可驳回。
        self.execute(
            "INSERT INTO honor_requests (kind, uid, name, honor_kind, alias, reason, status, created_at) "
            "VALUES ('local', ?, 'title_owner', 'yaowang', '新别称', '过期待审', 'pending', '2026-01-04')", (uid,))
        request_id, = self.fetchone(
            "SELECT id FROM honor_requests WHERE kind='local' AND uid=? AND status='pending'", (uid,))
        admin = self.reviewer()
        for approve, expected in ((True, 409), (False, 200)):
            status, data = admin.call("/api/admin/honor/decide", {"id": request_id, "approve": approve})
            self.assertEqual(status, expected, data)
        _, user = owner.call("/api/user")
        self.assertEqual((user["honor_kind"], user["honor_alias"], user["honor_reason"]),
                         ("yaowang", "青山", reason))
        self.assertFalse(user["honor_pending"])

    def test_non_yaowang_cannot_rename(self):
        client = self.client_for("not_yaowang")
        status, result = client.call("/api/honor/rename", {"alias": "无效", "reason": "我不是妖王"})
        self.assertEqual(status, 409, result)


if __name__ == "__main__":
    unittest.main()
