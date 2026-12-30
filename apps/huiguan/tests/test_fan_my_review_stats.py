"""Personal Fan Review stats: permission, owner isolation, rollback safety and kinds.

All storage is a temporary ``test`` fixture; no production database is touched.
"""

import json
import sqlite3
import sys
import threading
import unittest
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from http.cookies import SimpleCookie
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from test_fan_review import SEED, sheet, start, stop, upload  # noqa: E402

STATS_URL = "/api/fan/review/my-stats"


class RawClient:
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
            with urllib.request.urlopen(request, timeout=15) as response:
                cookie = SimpleCookie()
                for header in response.headers.get_all("Set-Cookie") or []:
                    cookie.load(header)
                if "session" in cookie:
                    self.session = cookie["session"].value
                return response.status, dict(response.headers), json.loads(response.read() or b"{}")
        except urllib.error.HTTPError as error:
            with error:
                return error.code, dict(error.headers), json.loads(error.read() or b"{}")


class FanMyReviewStatsTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        start(cls, SEED)
        cls.storage_root = cls.root.name
        cls.raw = RawClient(cls.base)
        cls.db_path = cls._find_db()
        conn = sqlite3.connect(cls.db_path)
        conn.execute(
            "INSERT INTO local_users (username, pass_hash, nickname, role, status, is_fan_reviewer, created_at, last_login) "
            "SELECT 'stats_extra_author', pass_hash, '统计临时作者', 'executor', 'active', 0, created_at, '' FROM local_users WHERE username='author_user'")
        conn.commit()
        conn.close()

    @classmethod
    def tearDownClass(cls):
        stop(cls)

    @classmethod
    def _find_db(cls):
        for db_file in Path(cls.storage_root).rglob("users.db"):
            return str(db_file)
        raise AssertionError("users.db not created")

    def login(self, username):
        client = RawClient(self.base)
        status, _, body = client.call("/api/auth", {"username": username, "password": "test-password-123"})
        self.assertEqual(status, 200, body)
        return client

    def my_uid(self, client):
        _, _, user = client.call("/api/user")
        return str(user.get("uid") or user.get("user_id") or "")

    def submit_card(self, author, code, *, image=None, art="human", name=None, story="首版设定说明文字"):
        body = sheet(code, name or code, story, image, art if image else None)
        status, _, result = author.call("/api/save-character", body)
        self.assertEqual(status, 200, result)
        status, _, result = author.call("/api/fan/publish", {"character_codes": [code]})
        self.assertEqual(status, 200, result)
        _, _, mine = author.call("/api/fan/my")
        return next(r for r in mine["characters"] if r["code"] == code)

    def insert_poster(self, name):
        now = datetime.now(timezone.utc).isoformat(timespec="seconds")
        conn = sqlite3.connect(self.db_path)
        cur = conn.execute("""INSERT INTO fan_characters
            (user_kind, user_uid, user_name, name, type, image_data, art_source, is_public, review_status, created_at, updated_at)
            VALUES ('local','999999','测试海报作者',?,'配色海报',?,'human',1,'pending',?,?)""",
            (name, upload(902), now, now))
        poster_id = cur.lastrowid
        conn.commit()
        conn.close()
        return poster_id

    def pending_in_queue(self, client, fid):
        status, _, queue = client.call("/api/fan/review/queue")
        self.assertEqual(status, 200, queue)
        return next(r for r in queue["characters"] if r["id"] == fid)

    def decide(self, client, fid, decision, version=None, **extra):
        item = self.pending_in_queue(client, fid)
        payload = {"id": fid, "decision": decision,
                   "review_version": version or item["review_version"], **extra}
        if decision == "reject" and "note" not in extra:
            payload["note"] = "请补充角色能力说明"
        return client.call("/api/fan/review/decide", payload)

    def test_01_permissions_and_no_store(self):
        status, _, _ = self.raw.call(STATS_URL)
        self.assertEqual(status, 401)
        author = self.login("author_user")
        self.assertEqual(author.call(STATS_URL)[0], 403)
        reviewer = self.login("reviewer_user")
        status, headers, body = reviewer.call(STATS_URL)
        self.assertEqual(status, 200, body)
        self.assertIn("no-store", headers.get("Cache-Control", ""))
        for key in ("uid", "user_id", "reviewed_by", "nickname"):
            self.assertNotIn(key, body)
        self.assertEqual(body["review_count"], body["approve_count"] + body["reject_count"])
        # New reviewer with zero decisions: approve_rate is null (rendered as '—'), not 0% or 100%.
        self.assertIsNone(body["approve_rate"])
        self.assertEqual(body["review_count"], 0)

    def test_02_isolation_ignores_supplied_owner(self):
        author = self.login("author_user")
        ra = self.login("reviewer_user")
        rb = self.login("reviewer2_user")
        uid_b = self.my_uid(rb)

        card_a1 = self.submit_card(author, "STAT-A1", name="统计甲一")
        card_a2 = self.submit_card(author, "STAT-A2", name="统计甲二")
        _, _, before_a = ra.call(STATS_URL + "?period=all")

        self.assertEqual(self.decide(ra, card_a1["id"], "approve")[0], 200)
        self.assertEqual(self.decide(ra, card_a2["id"], "reject")[0], 200)
        card_b1 = self.submit_card(author, "STAT-B1", name="统计乙一")
        self.assertEqual(self.decide(rb, card_b1["id"], "approve")[0], 200)

        # Another reviewer cannot see A's numbers by passing query params, and A's counts didn't include B's card.
        status, _, forged_b = rb.call(STATS_URL + f"?period=all&uid={self.my_uid(ra)}&actor_kind=local&actor_uid={self.my_uid(ra)}")
        self.assertEqual(status, 200)
        self.assertEqual(forged_b["review_count"], 1)
        self.assertEqual(forged_b["approve_count"], 1)
        self.assertEqual(forged_b["reject_count"], 0)
        self.assertEqual(forged_b["approve_rate"], 1.0)

        _, _, after_a = ra.call(STATS_URL + f"?period=all&uid={uid_b}")
        self.assertEqual(after_a["review_count"] - before_a["review_count"], 2)
        self.assertEqual(after_a["approve_count"] - before_a["approve_count"], 1)
        self.assertEqual(after_a["reject_count"] - before_a["reject_count"], 1)

    def test_03_repeated_reviews_and_failed_attempts_not_counted(self):
        author = self.login("author_user")
        reviewer = self.login("reviewer_user")
        card = self.submit_card(author, "STAT-REPEAT", name="反复送审样例")
        _, _, start = reviewer.call(STATS_URL + "?period=all")

        self.assertEqual(self.decide(reviewer, card["id"], "reject")[0], 200)
        status, _, result = author.call("/api/fan/publish", {"character_codes": ["STAT-REPEAT"]})
        self.assertEqual(status, 400, result)
        self.assertEqual(result["issues"][0]["code"], "fan_review_cooldown")
        self.assertTrue(0 < result["issues"][0]["retry_after"] <= 300)
        # Move the rejected timestamp past the 300s requeue cooldown in the temporary test DB only.
        old_time = (datetime.now(timezone.utc) - timedelta(minutes=10)).isoformat()
        conn = sqlite3.connect(self.db_path)
        conn.execute("UPDATE fan_characters SET reviewed_at=? WHERE id=?", (old_time, card["id"]))
        conn.commit()
        conn.close()
        # Toggle off and back on requeues the same gallery card for review (same as existing review test).
        self.assertEqual(author.call("/api/fan/toggle", {"id": card["id"], "is_public": False})[0], 200)
        status, _, toggled = author.call("/api/fan/toggle", {"id": card["id"], "is_public": True})
        self.assertEqual(status, 200, toggled)
        self.assertEqual(self.pending_in_queue(reviewer, card["id"])["id"], card["id"])

        # Stale review_version -> 409, not counted.
        self.assertEqual(self.decide(reviewer, card["id"], "approve", version="0" * 64)[0], 409)

        # Rejection without a reason -> 400, not counted.
        item = self.pending_in_queue(reviewer, card["id"])
        self.assertEqual(reviewer.call("/api/fan/review/decide", {
            "id": card["id"], "decision": "reject", "note": "", "review_version": item["review_version"]})[0], 400)

        self.assertEqual(self.decide(reviewer, card["id"], "approve")[0], 200)

        # Own submission -> 403 self-review forbidden, not counted.
        own_card = self.submit_card(reviewer, "STAT-SELF", name="审核员自己的稿")
        self.assertEqual(self.decide(reviewer, own_card["id"], "approve")[0], 403)

        _, _, end = reviewer.call(STATS_URL + "?period=all")
        self.assertEqual(end["review_count"] - start["review_count"], 2)
        self.assertEqual(end["approve_count"] - start["approve_count"], 1)
        self.assertEqual(end["reject_count"] - start["reject_count"], 1)

    def test_07_only_verified_history_no_double_count_or_backfill(self):
        reviewer = self.login("elder_user")
        uid = self.my_uid(reviewer)
        author = self.login("author_user")
        card = self.submit_card(author, "STAT-OLD")
        self.assertEqual(self.decide(reviewer, card["id"], "approve")[0], 200)
        before = reviewer.call(STATS_URL)[2]
        self.assertEqual(before["review_count"], 1)
        old = (datetime.now(timezone.utc) - timedelta(days=60)).isoformat()
        last_week = (datetime.now(timezone.utc) - timedelta(days=3)).isoformat()
        approve, reject = "review_approve", "review_reject"
        # Same card/action also occurs in the live ledger. Its matching history
        # timestamp is UTC with microseconds, not the ledger's local seconds.
        rows = [
            (card["id"], approve, "approved", old, "local", uid),
            (card["id"], reject, "rejected", last_week, "local", uid),
            (900090, approve, "approved", old, "local", uid),  # deleted card
            (900090, approve, "approved", old, "local", uid),  # exact duplicate
            (900091, approve, "rejected", old, "local", uid),
            (900092, reject, "rejected", "unknown", "local", uid),
            (900098, approve, "approved", "2025-02-30T00:00:00+00:00", "local", uid),
            (900093, "moderation_reopen", "pending", old, "local", uid),
            (900094, approve, "approved", old, "qq", uid),
            (900095, approve, "approved", old, "local", "another"),
            (900096, approve, "approved", old, "local", ""),
            (900097, approve, "approved", (datetime.now(timezone.utc) + timedelta(days=1)).isoformat(), "local", uid),
        ]
        with sqlite3.connect(self.db_path) as conn:
            conn.executemany("""INSERT INTO fan_history_events
                (card_id,action,new_status,created_at,actor_kind,actor_uid,actor_role,actor_name,
                 previous_status,previous_public,new_public,reason)
                VALUES (?,?,?,?,?,?,'elder','reviewer','pending',1,1,'test')""", rows)
        conn.close()
        for _ in range(2):
            status, _, result = reviewer.call(STATS_URL)
            self.assertEqual(status, 200)
            self.assertEqual((result["review_count"], result["approve_count"], result["reject_count"],
                              result["card_count"], result["approve_rate"]), (4, 3, 1, 2, 0.75))
            self.assertEqual(result["today"]["review_count"], 1)
            self.assertEqual(datetime.fromisoformat(result["tracked_since"]), datetime.fromisoformat(old))
        week = reviewer.call(STATS_URL + "?period=7d")[2]
        self.assertEqual((week["review_count"], week["card_count"]), (2, 1))
        with sqlite3.connect(self.db_path) as conn:
            self.assertEqual(conn.execute("""SELECT COUNT(*) FROM fan_review_decisions
                WHERE actor_kind='local' AND actor_uid=?""", (uid,)).fetchone()[0], 1)
        conn.close()

    def test_cooldown_exempts_approved_and_hand_drawn_cards(self):
        author = self.login("author_user")
        reviewer = self.login("reviewer_user")
        for code, image, art, decision in (
            ("CD-ART", upload(73), "human", "reject"),
            ("CD-TEXT", None, None, "approve"),
            ("CD-AI", upload(74), "ai", "approve"),
        ):
            with self.subTest(code=code):
                card = self.submit_card(author, code, image=image, art=art)
                self.assertEqual(self.decide(reviewer, card["id"], decision)[0], 200)
                for public in (False, True):
                    status, _, result = author.call("/api/fan/toggle", {"id": card["id"], "is_public": public})
                    self.assertEqual(status, 200, result)

    def test_04_art_correction_and_poster_recorded_without_snapshot(self):
        author = self.login("author_user")
        reviewer = self.login("reviewer_user")
        card = self.submit_card(author, "STAT-ART2AI", image=upload(901), art="human", name="改标AI样例")
        poster_1 = self.insert_poster("统计海报退")
        poster_2 = self.insert_poster("统计海报过")
        _, _, before = reviewer.call(STATS_URL + "?period=all")

        self.assertEqual(self.decide(reviewer, card["id"], "approve", art_source="ai")[0], 200)
        self.assertEqual(self.decide(reviewer, poster_1, "reject")[0], 200)
        self.assertEqual(self.decide(reviewer, poster_2, "approve")[0], 200)

        _, _, after = reviewer.call(STATS_URL + "?period=all")
        self.assertEqual(after["review_count"] - before["review_count"], 3)
        self.assertEqual(after["approve_count"] - before["approve_count"], 2)
        self.assertEqual(after["reject_count"] - before["reject_count"], 1)

        conn = sqlite3.connect(self.db_path)
        kinds = dict(conn.execute(
            "SELECT card_id, review_kind FROM fan_review_decisions WHERE card_id IN (?,?,?) AND actor_kind='local' AND actor_uid=?",
            (card["id"], poster_1, poster_2, self.my_uid(reviewer))).fetchall())
        poster_snaps = conn.execute(
            "SELECT COUNT(*) FROM fan_history_snapshots WHERE card_id IN (?,?)", (poster_1, poster_2)).fetchone()[0]
        conn.close()
        self.assertEqual(kinds, {card["id"]: "ai", poster_1: "poster", poster_2: "poster"})
        self.assertEqual(poster_snaps, 0, "poster decisions must not create gallery history snapshots")

    def test_05_period_filter_and_invalid_period(self):
        reviewer = self.login("reviewer2_user")
        conn = sqlite3.connect(self.db_path)
        uid = self.my_uid(reviewer)
        yesterday = (datetime.now(timezone.utc).astimezone() - timedelta(days=1)).isoformat(timespec="seconds")
        conn.execute("""INSERT INTO fan_review_decisions
            (card_id, actor_kind, actor_uid, action, previous_status, review_kind, created_at)
            VALUES (9900001,'local',?,'review_reject','pending','text',?)""", (uid, yesterday))
        conn.commit()
        conn.close()

        _, _, all_time = reviewer.call(STATS_URL + "?period=all")
        _, _, today = reviewer.call(STATS_URL + "?period=today")
        _, _, week = reviewer.call(STATS_URL + "?period=7d")
        # The synthetic row was written yesterday, so it appears in cumulative and 7d but not today.
        self.assertEqual(week["review_count"] - today["review_count"], 1)
        self.assertEqual(week["reject_count"] - today["reject_count"], 1)
        self.assertGreaterEqual(all_time["review_count"], week["review_count"])
        self.assertEqual(today["review_count"], today["approve_count"] + today["reject_count"])
        self.assertIsNotNone(all_time["tracked_since"])

        status, _, body = reviewer.call(STATS_URL + "?period=forever")
        self.assertEqual(status, 400)
        self.assertEqual(body.get("code"), "invalid_period")

    def test_06_concurrent_decisions_count_only_the_winner(self):
        author = self.login("author_user")
        ra, rb = self.login("reviewer_user"), self.login("reviewer2_user")
        card = self.submit_card(author, "STAT-RACE", name="并发抢审样例")
        item = self.pending_in_queue(ra, card["id"])
        _, _, a0 = ra.call(STATS_URL + "?period=all")
        _, _, b0 = rb.call(STATS_URL + "?period=all")

        results = []
        def worker(client, decision):
            results.append(client.call("/api/fan/review/decide", {
                "id": card["id"], "decision": decision, "note": "并发退回",
                "review_version": item["review_version"]})[0])

        t1 = threading.Thread(target=worker, args=(ra, "approve"))
        t2 = threading.Thread(target=worker, args=(rb, "reject"))
        t1.start(); t2.start(); t1.join(10); t2.join(10)
        self.assertEqual(sorted(results), [200, 409])

        _, _, a1 = ra.call(STATS_URL + "?period=all")
        _, _, b1 = rb.call(STATS_URL + "?period=all")
        self.assertEqual((a1["review_count"] - a0["review_count"]) + (b1["review_count"] - b0["review_count"]), 1)


if __name__ == "__main__":
    unittest.main(verbosity=1)
