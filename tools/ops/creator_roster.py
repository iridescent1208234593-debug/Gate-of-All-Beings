"""Private operator import for reviewed roster rows. No public route or role grants."""
import argparse
from collections import Counter, defaultdict
from contextlib import closing
import hashlib
import json
from pathlib import Path
import sqlite3
import sys


def plan(db, rows, creator_kind):
    """Match login names exactly. A display name can only disqualify a match."""
    if creator_kind not in ("resident_creator", "guest_creator") or not rows:
        raise ValueError("请指定名录与共创身份")
    numbers = set()
    entries = []
    for row in rows:
        number = row["row"]
        if type(number) is not int or number < 1 or number in numbers:
            raise ValueError("请核对原表行号")
        numbers.add(number)
        entries.append((number, row["member_id"].strip(), row["username"].strip()))
    ids = Counter(key for _, key, _ in entries)
    names = Counter(name.casefold() for _, _, name in entries)
    owners = defaultdict(set)
    logins = {}
    for uid, login, nick, status in db.execute("SELECT uid,username,nickname,status FROM local_users"):
        owner = ("local", str(uid))
        owners[login.casefold()].add(owner)
        if nick:
            owners[nick.strip().casefold()].add(owner)
        if status == "active":
            logins[login] = owner
    for uid, nick in db.execute("SELECT user_id,nickname FROM users WHERE nickname IS NOT NULL"):
        owners[nick.strip().casefold()].add(("usso", str(uid)))
    # An explicit removal must survive later imports, including a recycled login name.
    prior = {json.loads(row[0])["member_key"] for row in db.execute(
        "SELECT detail FROM creator_audit WHERE event='roster_binding'")}
    results, selected = {}, []
    for number, key, name in sorted(entries):
        member_key = hashlib.sha256(key.encode()).hexdigest()
        owner = logins.get(name)
        if not key or ids[key] != 1:
            reason = "check_id"
        elif not name:
            reason = "missing_login"
        elif names[name.casefold()] != 1:
            reason = "duplicate_login"
        elif len(owners[name.casefold()]) > 1:
            reason = "ambiguous"
        elif not owner:
            reason = "no_active_login"
        elif member_key in prior or db.execute(
                "SELECT 1 FROM creator_memberships WHERE kind=? AND uid=?", owner).fetchone():
            reason = "protected"
        else:
            public = db.execute("SELECT public_profile FROM creator_profiles WHERE kind=? AND uid=?", owner).fetchone()
            selected.append((number, member_key, owner, bool(public and public[0])))
            reason = "ready"
        results[number] = reason
    payload = json.dumps([creator_kind, sorted(entries), selected, results], separators=(",", ":"))
    return {"rows": results, "ready": len(selected), "withdraw_public": sum(s[3] for s in selected),
            "fingerprint": hashlib.sha256(payload.encode()).hexdigest()}, selected


def process(db, rows, creator_kind, *, apply=None):
    import creator_directory as creators

    db.execute("BEGIN IMMEDIATE" if apply is not None else "BEGIN")
    try:
        report, selected = plan(db, rows, creator_kind)
        if apply is None:
            db.rollback()
            return report
        if not selected or apply != report["fingerprint"]:
            raise ValueError("名录或账户状态已变化，请重新核对")
        actor = {"kind": "operator", "uid": "creator_roster"}
        for number, member_key, owner, _ in selected:
            creators._save_membership(db, actor, owner, {"creator_kind": creator_kind})
            creators.audit(db, actor, owner, "roster_binding", {
                "member_key": member_key, "row": number, "batch": apply, "creator_kind": creator_kind,
            })
        db.commit()
        return {**report, "applied": len(selected)}
    except BaseException:
        db.rollback()
        raise


def main():
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "services/platform"))
    import storage_paths

    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--kind", required=True, choices=("resident_creator", "guest_creator"))
    parser.add_argument("--apply", metavar="REVIEWED_FINGERPRINT")
    args = parser.parse_args()
    rows = json.load(sys.stdin)
    storage_paths.require_ready()
    path = storage_paths.huiguan_data_dir() / "users.db"
    mode = "ro" if args.apply is None else "rw"
    with closing(sqlite3.connect(path.as_uri() + "?mode=" + mode, uri=True)) as db:
        db.row_factory = sqlite3.Row
        print(json.dumps(process(db, rows, args.kind, apply=args.apply)))


if __name__ == "__main__":
    main()
