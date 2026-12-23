"""Public repository counts for the hall. No account or visitor data goes upstream."""

import http.client
import json
import threading
import time
import urllib.request

_ENDPOINT = "https://api.github.com/repos/iridescent1208234593-debug/Gate-of-All-Beings"
_lock = threading.Lock()
_counts = {}
_next_refresh = 0.0


def _read_counts():
    request = urllib.request.Request(_ENDPOINT, headers={
        "Accept": "application/vnd.github+json",
        "User-Agent": "Iridescently-Huiguan",
    })
    with urllib.request.urlopen(request, timeout=3) as response:
        data = json.loads(response.read(65536))
    result = {key: data[key] for key in ("stargazers_count", "forks_count")}
    if any(type(value) is not int or value < 0 for value in result.values()):
        raise ValueError("Invalid repository counts")
    return result


def counts():
    """Refresh at most once per 15 minutes per process. Serve stale on failure."""
    global _counts, _next_refresh
    with _lock:
        now = time.monotonic()
        if now < _next_refresh:
            return _counts
        # Reserve this refresh before doing network I/O outside the lock.
        _next_refresh = now + 300
    try:
        fresh = _read_counts()
    except (OSError, http.client.HTTPException, ValueError, KeyError, TypeError):
        return _counts
    with _lock:
        _counts = fresh
        _next_refresh = time.monotonic() + 900
        return _counts
