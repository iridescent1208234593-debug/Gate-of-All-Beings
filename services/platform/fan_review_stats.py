"""Append-only Fan Review decision ledger and per-reviewer counts.

`fan_characters` only keeps the latest review result, and `fan_history_events`
does not record poster decisions or the kind that was reviewed at the time.
This table records every successful reviewer decision (including posters) in
the same transaction as the card update, so personal totals never count failed
or rolled-back attempts and never disappear when cards are removed.
Read-only aggregation also includes attributable, successful history events.
It never synthesizes ledger rows or infers a decision from a card's state.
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


# Ordinary decisions can occur in both tables. Their timestamps use different
# clocks/precision, so matching individual entries by time can double-count.
# Choose ONE source per owner/card/action across all time, before filtering.
# More rows win; ties keep the ledger. Partial overlaps can undercount by design.
_STATS_SQL = f"""
WITH evidence AS (
    SELECT card_id, action, created_at, 0 AS historical
    FROM fan_review_decisions
    WHERE actor_kind=:kind AND actor_uid=:uid
    UNION ALL
    SELECT DISTINCT card_id, action, created_at, 1 AS historical
    FROM fan_history_events
    WHERE actor_kind=:kind AND actor_uid=:uid
      AND typeof(card_id)='integer' AND card_id>0
      AND previous_public=1 AND new_public=1
      AND previous_status IN ('pending', 'approved', 'rejected')
      AND ((action='review_approve' AND new_status='approved')
        OR (action='review_reject' AND new_status='rejected'))
      -- fan_gallery_history.record writes ISO-8601 UTC, with optional microseconds.
      AND (substr(created_at,-6)='+00:00' OR substr(created_at,-1)='Z')
      AND substr(created_at,1,4)>'0000'
      AND strftime('%Y-%m-%dT%H:%M:%S',substr(created_at,1,19),'+0 days')=substr(created_at,1,19)
      AND julianday(created_at)<=julianday('now')
), sources AS (
    SELECT card_id, action, SUM(historical) > SUM(1 - historical) AS historical
    FROM evidence GROUP BY card_id, action
), decisions AS (
    SELECT card_id, action, created_at, julianday(created_at) AS stamp
    FROM evidence JOIN sources USING (card_id, action, historical)
)
SELECT selected.*, (SELECT created_at FROM decisions ORDER BY stamp, created_at LIMIT 1) AS tracked_since
FROM (
    {_AGGREGATE_SQL} FROM decisions WHERE :start IS NULL OR stamp>=julianday(:start)
) AS selected
UNION ALL
{_AGGREGATE_SQL}, NULL FROM decisions WHERE stamp>=julianday(:today)
"""


def _counts(row):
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
    now = datetime.now(timezone.utc)
    start = period_start(period, now)
    selected, today = conn.execute(_STATS_SQL, {
        "kind": str(actor["kind"]), "uid": str(actor["uid"]),
        "start": start, "today": period_start("today", now),
    }).fetchall()
    first = selected["tracked_since"]
    return {
        **_counts(selected),
        "period": period,
        "since": start,
        "tracked_since": datetime.fromisoformat(first).astimezone().isoformat() if first else None,
        "today": _counts(today),
    }
