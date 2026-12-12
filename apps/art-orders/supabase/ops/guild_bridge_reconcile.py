"""Plan and apply title reconciliation for one candidate draft and three sandbox records."""

import argparse
from contextlib import closing
from dataclasses import asdict
from getpass import getpass
from hmac import compare_digest
import json
import os
from pathlib import Path
import re
import sqlite3
import sys
from uuid import UUID

from guild_bridge_candidate import CandidateError, CandidateRest, CandidateSite

CLOUD_SIDES = ("issue", "task", "record")
SIDES = (*CLOUD_SIDES, "website")


def _require(condition, message):
    if not condition:
        raise CandidateError(message)


def _receipt(cloud, site, receipt, digest):
    _require(isinstance(receipt, list) and len(receipt) > 2, "Incomplete sandbox receipt")
    start, end = receipt[0], receipt[-1]
    run = site.identity["run_id"]
    _require(start["event"] == "started" and start["run_id"] == run and end["event"] == "completed"
             and start["binding_sha256"] == digest(cloud.binding), "Unverified sandbox receipt or binding")
    identities = end["identities"]
    _require(set(identities) == set(CLOUD_SIDES), "Sandbox receipt must contain exactly three objects")
    for side, keys, pattern in (
        ("issue", {"number", "id"}, None),
        ("task", {"guid"}, r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}"),
        ("record", {"record_id"}, r"rec[a-zA-Z0-9]{5,60}"),
    ):
        identity = identities[side]
        _require(isinstance(identity, dict) and set(identity) == keys and (
            all(type(value) is int and value > 0 for value in identity.values()) if pattern is None
            else isinstance(next(iter(identity.values())), str) and re.fullmatch(pattern, next(iter(identity.values())))
        ), "Invalid sandbox receipt identity")
        _require(any(event.get("event") == "acknowledged" and event.get("operation") == "create"
                     and event.get("system") == side and event.get("identity") == identity for event in receipt),
                 "Sandbox receipt does not bind a created record")
    marker = "collab-bridge-canary/" + run
    title = marker + " Feishu Base origin"
    seen = {event.get("system"): event.get("title") for event in receipt if event.get("event") == "verified"}
    _require(all(seen.get(side) == title for side in CLOUD_SIDES), "Sandbox receipt lacks converged title verification")
    return marker, identities, title


def reconcile_candidate(cloud, site, receipt, db, *, digest, source=None, approve=None, recover=False):
    """Return a four-way plan by default. An exact digest authorizes one attempt."""
    _require(source is None or source in SIDES, "Invalid title source")
    _require(not recover or (source is None and approve is None), "Recovery rejects source and approval arguments")
    marker, identities, initial = _receipt(cloud, site, receipt, digest)
    identity = {"receipt": digest(receipt), "website": site.identity}
    key = site.identity["run_id"]
    cloud.preflight()

    def read_all():
        values = {side: {"title": cloud.read(side, identities[side], marker)} for side in CLOUD_SIDES}
        values["website"] = asdict(site.read())
        _require(all(isinstance(item["title"], str) and item["title"] == item["title"].strip()
                     and 0 < len(item["title"]) <= 256 for item in values.values()),
                 "One or more targets have an invalid title")
        return values

    db.executescript("""
        CREATE TABLE IF NOT EXISTS candidate_binding (
            run TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, title TEXT NOT NULL, revision INTEGER NOT NULL
        );
        CREATE TABLE IF NOT EXISTS candidate_attempts (
            id INTEGER PRIMARY KEY, run TEXT NOT NULL, approval TEXT NOT NULL UNIQUE, plan TEXT NOT NULL,
            state TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
        CREATE TABLE IF NOT EXISTS candidate_delivery (
            id INTEGER PRIMARY KEY, attempt INTEGER NOT NULL, side TEXT NOT NULL, state TEXT NOT NULL,
            created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
        );
    """)
    with db:
        db.execute("BEGIN IMMEDIATE")
        fingerprint = digest(identity)
        db.execute("INSERT OR IGNORE INTO candidate_binding VALUES (?,?,?,0)", (key, fingerprint, initial))
        pinned, baseline, revision = db.execute(
            "SELECT fingerprint,title,revision FROM candidate_binding WHERE run=?", (key,)
        ).fetchone()
        _require(pinned == fingerprint, "Candidate or sandbox receipt was changed after binding")
        observed = read_all()
        titles = {side: entry["title"] for side, entry in observed.items()}
        pending = db.execute(
            "SELECT id, plan FROM candidate_attempts WHERE run=? AND state='pending'", (key,)
        ).fetchone()
        if pending:
            target = json.loads(pending[1])["title"]
            if recover and set(titles.values()) == {target}:
                db.execute("UPDATE candidate_attempts SET state='recovered' WHERE id=?", (pending[0],))
                db.execute("UPDATE candidate_binding SET title=?,revision=revision+1 WHERE run=?", (target, key))
                return {"state": "recovered", "title": target, "observed": titles}
            if recover and not db.execute(
                "SELECT 1 FROM candidate_delivery WHERE attempt=? LIMIT 1", (pending[0],)
            ).fetchone():
                db.execute("UPDATE candidate_attempts SET state='unused' WHERE id=?", (pending[0],))
                db.execute("UPDATE candidate_binding SET revision=revision+1 WHERE run=?", (key,))
                return {"state": "unused_approval", "observed": titles}
            return {"state": "recovery_required", "target": target, "observed": titles}
        _require(not recover, "No pending delivery to inspect")
        changed = {side: title for side, title in titles.items() if title != baseline}
        if not changed:
            _require(approve is None, "The approved plan is no longer current")
            return {"state": "in_sync", "title": baseline}
        if len(set(changed.values())) != 1:
            _require(approve is None, "Conflicting edits require a fresh, unambiguous plan")
            return {"state": "conflict", "observed": titles, "baseline": baseline}
        if source is None:
            _require(approve is None, "Choose the explicit title source before approving a plan")
            return {"state": "choose_source", "observed": titles, "sources": list(changed)}
        _require(source in changed, "Selected source did not supply the changed title")
        title = changed[source]
        plan = {"run": key, "revision": revision, **identity, "baseline": baseline, "source": source,
                "before": observed, "title": title, "targets": [side for side in SIDES if titles[side] != title]}
        approval = digest(plan)
        if approve is None:
            return {"state": "review", "approve": approval, **plan}
        _require(isinstance(approve, str) and re.fullmatch(r"[0-9a-f]{64}", approve)
                 and compare_digest(approve, approval), "Plan changed. Review the current digest")
        attempt = db.execute(
            "INSERT INTO candidate_attempts(run,approval,plan,state) VALUES (?,?,?,'pending')",
            (key, approval, json.dumps(plan, ensure_ascii=False)),
        ).lastrowid

    current = observed.copy()
    for side in plan["targets"]:
        _require(read_all() == current, "Concurrent title or candidate version change. Inspect the pending delivery")
        with db:
            db.execute("INSERT INTO candidate_delivery(attempt,side,state) VALUES (?,?,'intent')", (attempt, side))
        if side == "website":
            prior = site.read()
            _require(asdict(prior) == current[side], "Candidate work order changed before write")
            current[side] = asdict(site.update(prior, title))
        else:
            cloud.update(side, identities[side], title)
            current[side] = {"title": title}
        _require(read_all() == current, "Remote readback differs. Inspect the pending delivery")
        with db:
            db.execute("INSERT INTO candidate_delivery(attempt,side,state) VALUES (?,?,'verified')", (attempt, side))

    _require(read_all() == current, "Final readback differs. Inspect the pending delivery")
    with db:
        db.execute("UPDATE candidate_attempts SET state='verified' WHERE id=? AND state='pending'", (attempt,))
        db.execute("UPDATE candidate_binding SET title=?,revision=revision+1 WHERE run=?", (title, key))
    return {"state": "verified", "title": title}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--bridge", type=Path, required=True, help="trusted local collaboration sandbox directory")
    parser.add_argument("--manifest", type=Path, required=True, help="dedicated cloud sandbox manifest")
    parser.add_argument("--run-id", type=UUID, required=True)
    parser.add_argument("--order-id", type=int, required=True)
    parser.add_argument("--candidate-url", required=True, help="candidate Supabase loopback URL with port")
    parser.add_argument("--publishable-key", required=True, help="candidate public Supabase key")
    parser.add_argument("--source", choices=SIDES)
    parser.add_argument("--approve", help="exact digest from the reviewed plan")
    parser.add_argument("--recover", action="store_true", help="verify pending delivery using readback only")
    args = parser.parse_args()
    bridge_error = CandidateError
    try:
        environment = os.environ.get("IRIDESCENTLY_ENVIRONMENT")
        _require(environment in ("candidate", "test"), "Choose candidate or test environment")
        storage = os.environ.get("IRIDESCENTLY_STORAGE_ROOT")
        _require(storage and Path(storage).is_absolute(), "Choose an explicit candidate runtime storage root")
        runtime = Path(storage).resolve(strict=True)
        directory = runtime / "guild-work-order-bridge"
        _require(directory.resolve() == directory, "Candidate journal directory is redirected")
        directory.mkdir(exist_ok=True)
        sys.path.insert(0, str(args.bridge.resolve(strict=True)))
        from cloud_probe import Cli, ProbeError, Sandbox, STATE, validate_binding
        from reconcile import digest
        bridge_error = ProbeError

        binding = validate_binding(json.loads(args.manifest.read_text(encoding="utf-8-sig")))
        receipt_path = STATE / f"{args.run_id}.jsonl"
        _require(receipt_path.stat().st_size <= 128 * 1024, "Sandbox receipt is too large")
        receipt = [json.loads(line) for line in receipt_path.read_text(encoding="utf-8").splitlines()]
        transport = CandidateRest(args.candidate_url, args.publishable_key, getpass("Candidate user access token: "),
                                  environment)
        site = CandidateSite(transport, args.run_id, args.order_id)
        site.read()
        cli = Cli.installed()
        cli.authorize(binding)
        # Hold one local operator lock while the durable journal commits individual delivery intents.
        lock_path = directory / "operator.sqlite3"
        journal_path = directory / "reconcile.sqlite3"
        _require(all(path.resolve() == path for path in (lock_path, journal_path)), "Candidate state file is redirected")
        with closing(sqlite3.connect(lock_path, timeout=0)) as lock, closing(sqlite3.connect(journal_path)) as db:
            lock.execute("BEGIN IMMEDIATE")
            result = reconcile_candidate(Sandbox(binding, cli), site, receipt, db, digest=digest,
                                         source=args.source, approve=args.approve, recover=args.recover)
        print(json.dumps(result, ensure_ascii=False))
        return 0
    except (CandidateError, OSError, sqlite3.Error, ImportError, KeyError, TypeError, ValueError) as error:
        print(f"Candidate bridge stopped ({type(error).__name__}). {error if isinstance(error, CandidateError) else ''}",
              file=sys.stderr)
        return 1
    except bridge_error as error:
        print(f"Candidate bridge stopped. {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
