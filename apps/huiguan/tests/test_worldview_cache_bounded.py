"""The世界观 gallery read cache must stay bounded against anonymous query spam.

`GET /api/official/characters` caches its page under a key built from the caller's search text,
range and page number. Every distinct query used to add a permanent entry until the worldview
database's mtime changed, so an unauthenticated client could grow the process's memory without
limit by walking distinct `q`/`page` values (a cheap denial of service).

This test fails against the audited code (one entry per distinct query, beyond the cap) and
passes after `_wv_set` evicts the oldest list entry once the cache is full.
"""

import json
import os
import sys
import tempfile
import threading
import unittest
import urllib.error
import urllib.request
from contextlib import closing
from http.server import ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
TEMP = tempfile.TemporaryDirectory(prefix="huiguan-wv-cache-", ignore_cleanup_errors=True)
sys.path.insert(0, str(ROOT / "services" / "platform"))
from testing_storage import configure  # noqa: E402

configure(TEMP.name)
os.environ["HX_SSO_SECRET"] = "test-only-cache-secret"
sys.path.insert(0, str(ROOT / "apps" / "huiguan"))
import sqlite3  # noqa: E402

import server_huiguan as huiguan  # noqa: E402

class Quiet(huiguan.Handler):
    def log_message(self, *_):
        pass


ROWS = 40
CACHE_LIMIT = getattr(huiguan, "_WV_CACHE_LIMIT", 512)  # 修复前没有这个上限，按目标值取 512
QUERIES = CACHE_LIMIT + 88  # 明显超过上限：修复前一个查询就是一个常驻条目


class WorldviewCacheBoundTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.world = Path(TEMP.name) / "worldview-cache.db"
        with closing(sqlite3.connect(cls.world)) as db, db:
            db.executescript("""
                CREATE TABLE characters (
                    id INTEGER PRIMARY KEY, name TEXT, aliases TEXT, type TEXT,
                    thumb_path TEXT, completeness INTEGER, merged_to TEXT, category TEXT);
                CREATE TABLE character_images (
                    id INTEGER PRIMARY KEY, character_id INTEGER, image_path TEXT, sort_order INTEGER);
                CREATE VIEW v_character_gallery AS SELECT * FROM characters;
            """)
            db.executemany("INSERT INTO characters VALUES (?,?,?,?,?,?,?,?)",
                           ((i, f"Fixture {i:04d}", "", "", "", 4, None, "") for i in range(1, ROWS + 1)))
        huiguan.WV_DB = str(cls.world)
        cls.server = ThreadingHTTPServer(("127.0.0.1", 0), Quiet)
        threading.Thread(target=cls.server.serve_forever, daemon=True).start()
        cls.base = f"http://127.0.0.1:{cls.server.server_port}"

    @classmethod
    def tearDownClass(cls):
        cls.server.shutdown()
        cls.server.server_close()
        # TEMP 与其它进程内测试一样留给解释器退出；scraping_observer 的日志句柄在 Windows 上
        # 仍打开，立即 rmtree 会报 WinError 32（仓库已知的 Windows 清理问题）。

    def fetch(self, query):
        with urllib.request.urlopen(f"{self.base}/api/official/characters?{query}", timeout=10) as response:
            self.assertEqual(response.status, 200)
            return json.loads(response.read())

    def test_distinct_searches_cannot_grow_the_cache_without_limit(self):
        first = None
        for index in range(QUERIES):
            payload = self.fetch(f"q=fixture{index:04d}&limit=60")
            if first is None:
                first = payload
        cache = huiguan._WV_CACHE["data"]
        self.assertLessEqual(len(cache), CACHE_LIMIT, f"世界观缓存条目 {len(cache)} 超过上限 {CACHE_LIMIT}")
        # 缓存仍然可用：同一查询第二次命中，结果与首次一致。
        repeat = self.fetch("q=fixture0000&limit=60")
        self.assertEqual(repeat["total"], first["total"])
        self.assertEqual([item["id"] for item in repeat["characters"]],
                         [item["id"] for item in first["characters"]])


if __name__ == "__main__":
    unittest.main()
