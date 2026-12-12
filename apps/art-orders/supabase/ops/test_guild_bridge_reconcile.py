"""Synthetic four-way exercise, using the sandbox probe's transport fixtures."""

from base64 import urlsafe_b64encode
from contextlib import closing
import json
import sqlite3
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest

from cloud_probe import ProbeError, Sandbox, run_canary
from reconcile import digest
from test_cloud_probe import BINDING, Fake, RECORD, RUN, TASK

from guild_bridge_candidate import CandidateError, CandidateRest, CandidateSite, READ_RPC, UPDATE_RPC
from guild_bridge_reconcile import reconcile_candidate


class CandidateRpc:
    def __init__(self, title):
        self.calls = []
        self.row = {"id": 23, "status": "draft", "source_key": f"collab-bridge-canary:{RUN}",
                    "title": title, "version": "1"}
        self.fail_after_update = False

    def change(self, title):
        self.row.update(title=title, version=str(int(self.row["version"]) + 1))

    def __call__(self, rpc, arguments):
        self.calls.append(rpc)
        assert arguments["p_run_id"] == str(RUN)
        assert arguments["p_order_id"] == self.row["id"]
        if rpc == UPDATE_RPC:
            if arguments["p_expected_version"] != self.row["version"]:
                raise CandidateError("stale version")
            self.change(arguments["p_title"])
            if self.fail_after_update:
                raise CandidateError("simulated lost response after title update")
        else:
            assert rpc == READ_RPC
        return [self.row.copy()]


class CandidateBridgeTest(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(TemporaryDirectory()))
        self.fake = Fake()
        self.cloud = Sandbox(BINDING, self.fake)
        run_canary(self.cloud, self.root, RUN)
        path = self.root / f"{RUN}.jsonl"
        self.receipt = [json.loads(line) for line in path.read_text().splitlines()]
        self.initial = f"collab-bridge-canary/{RUN} Feishu Base origin"
        self.rpc = CandidateRpc(self.initial)
        self.site = CandidateSite(self.rpc, RUN, 23)
        self.database = self.root / "four-way.sqlite"
        self.issue = self.fake.items[self.fake.repo + "/issues/21"]
        self.task = self.fake.items[self.fake.tasks + "/" + TASK]
        self.record = self.fake.items[self.fake.table + "/records/" + RECORD]["fields"]

    def sync(self, **options):
        with closing(sqlite3.connect(self.database)) as db:
            return reconcile_candidate(self.cloud, self.site, self.receipt, db, digest=digest, **options)

    def approve(self, source):
        plan = self.sync(source=source)
        self.assertEqual(plan["state"], "review")
        return self.sync(source=source, approve=plan["approve"])

    def test_operator_can_apply_edits_from_website_github_task_and_base(self):
        edit = [
            ("website", self.rpc.change),
            ("issue", lambda title: self.issue.update(title=title)),
            ("task", lambda title: self.task.update(summary=title)),
            ("record", lambda title: self.record.update({"Canary Title": title})),
        ]
        writes = len(self.fake.mutations())
        self.assertEqual(self.sync()["state"], "in_sync")
        for index, (source, change) in enumerate(edit):
            title = f"Synthetic title {index}"
            change(title)
            self.assertEqual(self.sync()["state"], "choose_source")
            self.assertEqual(len(self.fake.mutations()), writes)
            self.assertEqual(self.approve(source), {"state": "verified", "title": title})
            writes += 3 if source == "website" else 2
            self.assertEqual(len(self.fake.mutations()), writes)
            self.assertEqual(self.sync()["state"], "in_sync")
            self.assertEqual({self.issue["title"], self.task["summary"], self.record["Canary Title"],
                              self.rpc.row["title"]}, {title})

    def test_conflicting_edits_and_candidate_version_change_invalidate_plan(self):
        self.issue["title"] = "GitHub edit"
        plan = self.sync(source="issue")
        self.rpc.change(self.initial)
        with self.assertRaisesRegex(CandidateError, "Plan changed"):
            self.sync(source="issue", approve=plan["approve"])
        self.rpc.change("Website edit")
        self.assertEqual(self.sync()["state"], "conflict")
        self.assertEqual(len(self.fake.mutations()), 11)
        self.assertNotIn(UPDATE_RPC, self.rpc.calls)

    def test_lost_website_ack_recovers_by_readback_without_replaying(self):
        self.issue["title"] = "Reviewed edit"
        self.rpc.fail_after_update = True
        plan = self.sync(source="issue")
        with self.assertRaisesRegex(CandidateError, "lost response"):
            self.sync(source="issue", approve=plan["approve"])
        self.assertEqual(self.rpc.calls.count(UPDATE_RPC), 1)
        self.assertEqual(self.sync(source="issue", approve=plan["approve"])["state"], "recovery_required")
        self.assertEqual(self.sync(recover=True)["state"], "recovered")
        self.assertEqual(self.rpc.calls.count(UPDATE_RPC), 1)
        self.assertEqual(self.sync()["state"], "in_sync")

    def test_non_owned_cloud_record_stops_every_write(self):
        self.issue["title"] = "Approved before ownership changed"
        plan = self.sync(source="issue")
        self.record["Canary Marker"] = "not from this run"
        with self.assertRaises(ProbeError):
            self.sync(source="issue", approve=plan["approve"])
        self.assertNotIn(UPDATE_RPC, self.rpc.calls)


class CandidateTransportTest(unittest.TestCase):
    def test_rejects_production_proxy_and_privileged_credentials(self):
        def jwt(role):
            encode = lambda value: urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")
            return f'{encode({"alg": "HS256"})}.{encode({"role": role})}.signature'

        endpoint = "http://127.0.0.1:54321"
        for options in (
            ("https://official.supabase.co", jwt("anon"), jwt("authenticated"), "candidate"),
            (endpoint, jwt("anon"), jwt("authenticated"), "production"),
            (endpoint, jwt("service_role"), jwt("authenticated"), "candidate"),
            (endpoint, jwt("anon"), jwt("service_role"), "candidate"),
        ):
            with self.assertRaises(CandidateError):
                CandidateRest(*options)
        rest = CandidateRest(endpoint, jwt("anon"), jwt("authenticated"), "candidate")
        with self.assertRaises(CandidateError):
            rest("unscoped", {})


if __name__ == "__main__":
    unittest.main()
