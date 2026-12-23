import io
import sys
import unittest
from pathlib import Path
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[3] / "services" / "platform"))
import project_github as github


class ProjectCountsTest(unittest.TestCase):
    def setUp(self):
        self.now = 1.0
        github._counts = {}
        github._next_refresh = 0
        clock = patch.object(github.time, "monotonic", side_effect=lambda: self.now)
        clock.start()
        self.addCleanup(clock.stop)

    @patch.object(github.urllib.request, "urlopen")
    def test_allowlist_cache_and_recovery(self, fetch):
        fetch.side_effect = [
            io.BytesIO(b'{"stargazers_count":0,"forks_count":4,"owner":"omit"}'),
            TimeoutError(),
            io.BytesIO(b'{"stargazers_count":2,"forks_count":5}'),
        ]
        first = {"stargazers_count": 0, "forks_count": 4}
        self.assertEqual(github.counts(), first)
        self.assertEqual(github.counts(), first)
        self.assertEqual(fetch.call_count, 1)
        self.now += 901
        self.assertEqual(github.counts(), first)
        self.assertEqual(github.counts(), first)
        self.assertEqual(fetch.call_count, 2)
        self.now += 301
        self.assertEqual(github.counts(), {"stargazers_count": 2, "forks_count": 5})

    @patch.object(github.urllib.request, "urlopen")
    def test_missing_or_malformed_counts_are_never_zero_filled(self, fetch):
        for raw in (b"bad", b"{}", b'{"stargazers_count":true,"forks_count":4}',
                    b'{"stargazers_count":1,"forks_count":-2}'):
            self.now += 301
            fetch.return_value = io.BytesIO(raw)
            self.assertEqual(github.counts(), {})

    @patch.object(github.urllib.request, "urlopen")
    def test_concurrent_request_does_not_start_another_refresh(self, fetch):
        def respond(request, timeout):
            self.assertEqual(github.counts(), {})
            return io.BytesIO(b'{"stargazers_count":12,"forks_count":3}')

        fetch.side_effect = respond
        self.assertEqual(github.counts()["stargazers_count"], 12)
        self.assertEqual(fetch.call_count, 1)


if __name__ == "__main__":
    unittest.main()
