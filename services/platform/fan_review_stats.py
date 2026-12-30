"""Append-only Fan Review decision ledger and per-reviewer counts.

`fan_characters` only keeps the latest review result, and `fan_history_events`
does not record poster decisions or the kind that was reviewed at the time.
This table records every successful reviewer decision (including posters) in
the same transaction as the card update, so personal totals never count failed
or rolled-back attempts and never disappear when cards are removed.
"""

from datetime import datetime, timedelta, timezone

PERIODS = ("all", "today", "7d", "30d")
PERIOD_DAYS = {"7d": 7, "30d": 30}
ACTION_APPROVE = "review_approve"
ACTION_REJECT = "review_reject"

_AGGREGATE_SQL = f"""SELECT COUNT(*) AS review_count,
       COALESCE(SUM(CASE WHEN action='{ACTION_APPROVE}' THEN 1 ELSE 0 END), 0) AS approve_count,
       COALESCE(SUM(CASE WHEN action='{ACTION_REJECT}' THEN 1 ELSE 0 END), 0) AS reject_count,
       COUNT(DISTINCT card_id) AS card_count"""


def init_schema(conn):
    conn.execute("""CREATE TABLE IF NOT EXISTS fan_review_decisions(
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        card_id INTEGER NOT NULL,
        actor_kind TEXT NOT NULL,
        actor_uid TEXT NOT NULL,
        action TEXT NOT NULL CHECK(action IN ('review_approve', 'review_reject')),
        previous_status TEXT NOT NULL,
        review_kind TEXT NOT NULL CHECK(review_kind IN ('art', 'ai', 'text', 'poster')),
        created_at TEXT NOT NULL)""")
    conn.execute("""CREATE INDEX IF NOT EXISTS idx_fan_review_decisions_actor
                   ON fan_review_decisions(actor_kind, actor_uid, id)""")


def _day_start(now=None):
    local = (now or datetime.now(timezone.utc)).astimezone()
    return local.replace(hour=0, minute=0, second=0, microsecond=0)


def period_start(period, now=None):
    """Inclusive lower bound as local ISO-8601, or None for cumulative stats."""
    if period not in PERIODS:
        raise ValueError("unknown period")
    if period == "all":
        return None
    start = _day_start(now)
    if period in PERIOD_DAYS:
        start = start - timedelta(days=PERIOD_DAYS[period])
    return start.isoformat(timespec="seconds")


def _query_aggregate(conn, actor_key, start=None):
    where = "actor_kind=? AND actor_uid=?"
    params = list(actor_key)
    if start is not None:
        where += " AND julianday(created_at) >= julianday(?)"
        params.append(start)
    row = conn.execute(f"{_AGGREGATE_SQL} FROM fan_review_decisions WHERE {where}", params).fetchone()
    total = int(row["review_count"] or 0)
    approved = int(row["approve_count"] or 0)
    rejected = int(row["reject_count"] or 0)
    return {
        "review_count": total,
        "approve_count": approved,
        "reject_count": rejected,
        "approve_rate": round(approved / total, 4) if total else None,
        "card_count": int(row["card_count"] or 0),
    }


def record(conn, actor, card_id, action, previous_status, review_kind, created_at):
    if action not in (ACTION_APPROVE, ACTION_REJECT):
        raise ValueError("invalid review action")
    if not conn.in_transaction:
        raise RuntimeError("Fan review stats require an active write transaction")
    conn.execute("""INSERT INTO fan_review_decisions
                    (card_id, actor_kind, actor_uid, action, previous_status, review_kind, created_at)
                    VALUES (?,?,?,?,?,?,?)""",
                 (int(card_id), str(actor["kind"]), str(actor["uid"]), action,
                  str(previous_status or ""), review_kind, created_at))


def stats_for(conn, actor, period="all"):
    """Return only the requesting reviewer's own aggregates. Never queries by supplied user ids."""
    start = period_start(period)
    today_start = period_start("today")
    actor_key = (str(actor["kind"]), str(actor["uid"]))
    summary = _query_aggregate(conn, actor_key, start)
    first = conn.execute(
        """SELECT MIN(created_at) AS tracked_since FROM fan_review_decisions
           WHERE actor_kind=? AND actor_uid=?""", actor_key).fetchone()
    return {
        **summary,
        "period": period,
        "since": start,
        "tracked_since": first["tracked_since"] if first else None,
        "today": _query_aggregate(conn, actor_key, today_start),
    }
