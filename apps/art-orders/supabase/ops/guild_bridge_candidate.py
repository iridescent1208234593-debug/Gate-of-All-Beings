"""Versioned title access to one explicitly bound draft candidate work order."""

from base64 import b64decode
from dataclasses import dataclass
from http.client import HTTPException
import json
import re
from urllib.error import HTTPError, URLError
from urllib.request import HTTPRedirectHandler, ProxyHandler, Request, build_opener
from uuid import UUID


READ_RPC = "guild_read_bridge_work_order"
UPDATE_RPC = "guild_update_bridge_work_order_title"


class CandidateError(ValueError):
    """Candidate identity, permission, or version check failed."""


def _require(condition, message):
    if not condition:
        raise CandidateError(message)


def _jwt_role(value):
    if not isinstance(value, str) or len(value) > 8192 or not re.fullmatch(
        r"[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+", value,
    ):
        return None
    encoded = value.split(".")[1]
    try:
        payload = json.loads(b64decode(encoded + "=" * (-len(encoded) % 4), altchars=b"-_", validate=True))
        return payload.get("role") if isinstance(payload, dict) else None
    except (ValueError, UnicodeError, RecursionError):
        return None


class _NoRedirects(HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        return None


class CandidateRest:
    """Use the local candidate's Data API with an ordinary authenticated session."""

    allowed_rpcs = (READ_RPC, UPDATE_RPC)

    def __init__(self, endpoint, publishable_key, access_token, environment):
        _require(environment in ("candidate", "test"), "Candidate access requires IRIDESCENTLY_ENVIRONMENT=candidate or test")
        port = re.fullmatch(r"http://127\.0\.0\.1:([0-9]{1,5})", endpoint or "")
        _require(port and 1 <= int(port[1]) <= 65535, "Candidate API must be an explicit loopback URL and port")
        _require(isinstance(publishable_key, str) and (
            re.fullmatch(r"sb_publishable_[A-Za-z0-9_-]{16,120}", publishable_key)
            or _jwt_role(publishable_key) == "anon"
        ), "Supply only the candidate publishable or legacy anon key")
        # The server verifies the signature and the bound user's identity. This check rejects privileged credentials locally.
        _require(_jwt_role(access_token) == "authenticated", "Supply an ordinary authenticated candidate session token")
        self._endpoint = endpoint
        self._headers = {
            "Authorization": f"Bearer {access_token}", "apikey": publishable_key,
            "Accept": "application/json", "Content-Type": "application/json",
        }
        self._opener = build_opener(ProxyHandler({}), _NoRedirects())

    def __call__(self, rpc, arguments):
        _require(rpc in self.allowed_rpcs, "Unrecognized work-order candidate operation")
        request = Request(
            f"{self._endpoint}/rest/v1/rpc/{rpc}", data=json.dumps(arguments).encode(),
            headers=self._headers, method="POST",
        )
        try:
            with self._opener.open(request, timeout=10) as response:
                payload = response.read(16_385)
                _require(len(payload) <= 16_384, "Candidate response exceeds the expected size")
                return json.loads(payload)
        except HTTPError as error:
            status = error.code
            error.close()
            if status == 409:
                raise CandidateError("Candidate work order version changed") from None
            raise CandidateError(f"Candidate RPC returned HTTP {status}") from None
        except (URLError, HTTPException, OSError, UnicodeError, json.JSONDecodeError, RecursionError) as error:
            raise CandidateError(f"Candidate RPC response unavailable ({type(error).__name__})") from None


@dataclass(frozen=True)
class CandidateOrder:
    title: str
    version: str


class CandidateSite:
    """One candidate work order, bound by the same UUIDv4 as the cloud receipt."""

    def __init__(self, call, run_id, order_id):
        _require(isinstance(run_id, UUID) and run_id.version == 4, "Candidate binding requires the canary run UUIDv4")
        _require(type(order_id) is int and 0 < order_id < 2**63, "Candidate binding requires a valid work-order ID")
        self._call = call
        self._arguments = {"p_run_id": str(run_id), "p_order_id": order_id}

    @property
    def identity(self):
        return {"run_id": self._arguments["p_run_id"], "order_id": self._arguments["p_order_id"]}

    def _decode(self, payload):
        _require(isinstance(payload, list) and len(payload) == 1 and isinstance(payload[0], dict),
                 "Candidate binding or work order unavailable")
        row = payload[0]
        _require(type(row.get("id")) is int and row["id"] == self._arguments["p_order_id"],
                 "Candidate work-order ID differs from the binding")
        _require(row.get("source_key") == "collab-bridge-canary:" + self._arguments["p_run_id"]
                 and row.get("status") == "draft", "Candidate draft marker or status differs from the binding")
        title, version = row.get("title"), row.get("version")
        _require(isinstance(title, str) and 0 < len(title.strip()) <= 256, "Invalid candidate title")
        _require(isinstance(version, str) and re.fullmatch(r"[0-9]{1,10}", version),
                 "Invalid candidate row version")
        return CandidateOrder(title, version)

    def read(self):
        return self._decode(self._call(READ_RPC, self._arguments.copy()))

    def update(self, expected, title):
        _require(isinstance(expected, CandidateOrder) and isinstance(title, str)
                 and title == title.strip() and 0 < len(title) <= 256 and title != expected.title,
                 "Candidate write requires a previous version and a different nonempty title")
        _require(self.read() == expected, "Candidate work order changed before the write")
        result = self._decode(self._call(UPDATE_RPC, {
            **self._arguments, "p_expected_version": expected.version, "p_title": title,
        }))
        _require(result.title == title and result.version != expected.version,
                 "Candidate RPC did not verify the expected title and version")
        _require(self.read() == result, "Candidate work order changed after the write")
        return result
