"""All identities are fictitious. Exercise the real creator membership and audit functions."""
import json
from pathlib import Path
import sqlite3
import sys
import unittest

ROOT = Path(__file__).resolve().parents[3]
sys.path[:0] = [str(ROOT / "services/platform"), str(ROOT / "tools/ops")]
import creator_directory
import creator_roster


class RosterTest(unittest.TestCase):
    def setUp(self):
        self.db = sqlite3.connect(":memory:")
        self.addCleanup(self.db.close)
        self.db.row_factory = sqlite3.Row
        creator_directory.init_schema(self.db)
        self.db.executescript("""
            CREATE TABLE local_users(uid INTEGER PRIMARY KEY, username TEXT UNIQUE, nickname TEXT, status TEXT);
            CREATE TABLE users(user_id TEXT, nickname TEXT);
            INSERT INTO local_users VALUES (1,'test_login','Display name','active'),
                (2,'other_login','Another','active'), (3,'inactive','Hidden','banned'),
                (4,'similar','Unrelated','active'), (5,'elsewhere','Test','active');
            INSERT INTO users VALUES ('a','similar'), ('b','Only a nickname');
        """)
        self.rows = [{"row": i, "member_id": str(i), "username": value}
                     for i, value in enumerate(("test_login", "other_login", "inactive", "similar",
                                                "Only a nickname", "", "Display name", "Elsewhere"), 5)]
        self.kind = "resident_creator"

    def process(self, fingerprint=None):
        return creator_roster.process(self.db, self.rows, self.kind, apply=fingerprint)

    def test_login_only_publication_and_retries(self):
        self.db.execute("INSERT INTO creator_profiles(kind,uid,profile_slug,display_name,bio,links,public_profile,updated_at) "
                        "VALUES ('local','1','opaque','Art','','[]',1,0)")
        self.db.commit()
        report = self.process()
        self.assertEqual(report["ready"], 2)
        self.assertEqual(report["withdraw_public"], 1)
        self.assertNotIn("test_login", json.dumps(report))
        self.assertEqual(report["rows"][8], "ambiguous")
        self.assertIsNone(creator_directory.membership(self.db, ("local", "1")))
        self.assertEqual(self.process(report["fingerprint"])["applied"], 2)
        self.assertEqual(creator_directory.membership(self.db, ("local", "1"))["creator_kind"], self.kind)
        self.assertFalse(creator_directory.profile(self.db, ("local", "1"))["public_profile"])
        self.assertEqual(self.db.execute("SELECT count(*) FROM creator_audit").fetchone()[0], 4)
        self.db.execute("UPDATE creator_memberships SET creator_kind=NULL")
        self.db.execute("UPDATE local_users SET username='renamed' WHERE uid=1")
        self.db.execute("INSERT INTO local_users VALUES(6,'test_login','Reused','active')")
        self.db.commit()
        self.assertEqual(self.process()["ready"], 0)
        with self.assertRaises(ValueError):
            self.process(report["fingerprint"])

    def test_hold_duplicates_and_existing_memberships(self):
        self.rows.extend([{"row": 13, "member_id": "5", "username": ""},
                          {"row": 14, "member_id": "14", "username": "OTHER_LOGIN"}])
        self.assertEqual(self.process()["ready"], 0)
        self.rows = self.rows[:2]
        self.db.execute("INSERT INTO creator_memberships VALUES('local','1','guest_creator','[]','','')")
        self.db.commit()
        report = self.process()
        self.assertEqual(report["ready"], 1)
        self.assertEqual(report["rows"][5], "protected")

    def test_stale_preview_and_failed_batch_are_atomic(self):
        report = self.process()
        self.db.execute("UPDATE local_users SET uid=7 WHERE uid=2")
        self.db.commit()
        with self.assertRaises(ValueError):
            self.process(report["fingerprint"])
        self.db.execute("""CREATE TRIGGER reject_second BEFORE INSERT ON creator_memberships
            WHEN new.uid='7' BEGIN SELECT RAISE(ABORT,'reject'); END""")
        with self.assertRaises(sqlite3.IntegrityError):
            self.process(self.process()["fingerprint"])
        for table in ("creator_memberships", "creator_audit"):
            self.assertEqual(self.db.execute("SELECT count(*) FROM " + table).fetchone()[0], 0)


if __name__ == "__main__":
    unittest.main()
