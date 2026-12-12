"""Translate authenticated Feishu CLI events into typed candidate website RPCs."""

import argparse
from http.client import HTTPException
import json
import os
from pathlib import Path
import re
import subprocess
from urllib.error import HTTPError, URLError
from urllib.request import Request
from uuid import NAMESPACE_URL, UUID, uuid5

from guild_bridge_candidate import CandidateError, CandidateRest
from guild_chat_text import MARKER, normalize, reply


CREATE = "guild_create_group_order"
MOVE = "guild_move_group_order"
ACTIONS = {"publish", "claim", "progress", "submit", "accept", "return"}


class GroupOrderRest(CandidateRest):
    allowed_rpcs = (CREATE, MOVE)

    def _get(self, path):
        request = Request(f"{self._endpoint}{path}", headers=self._headers, method="GET")
        try:
            with self._opener.open(request, timeout=10) as response:
                payload = response.read(16_385)
            if len(payload) > 16_384:
                raise ValueError("Oversized candidate response")
            return json.loads(payload)
        except HTTPError as error:
            error.close()
            raise CandidateError("Candidate refused the identity or order check") from None
        except (URLError, HTTPException, OSError, ValueError, UnicodeError, RecursionError):
            raise CandidateError("Candidate identity or order check unavailable") from None

    def verified_subject(self):
        user = self._get("/auth/v1/user")
        if not isinstance(user, dict) or user.get("role") != "authenticated" or user.get("is_anonymous"):
            raise CandidateError("Candidate identity must be a regular authenticated user")
        try:
            return UUID(user["id"])
        except (AttributeError, KeyError, TypeError, ValueError):
            raise CandidateError("Candidate Auth did not confirm the session identity") from None

    def __call__(self, rpc, arguments):
        if rpc == MOVE:
            order_id = arguments["p_id"]
            if type(order_id) is not int or not 0 < order_id < 2**63:
                raise CandidateError("Invalid candidate order ID")
            orders = self._get(f"/rest/v1/guild_work_orders?select=id,title,created_by&id=eq.{order_id}")
            if not (isinstance(orders, list) and len(orders) == 1 and isinstance(orders[0], dict)
                    and orders[0].get("id") == order_id and isinstance(orders[0].get("created_by"), str)
                    and isinstance(orders[0].get("title"), str) and orders[0]["title"].startswith(MARKER)):
                raise CandidateError("The bound chat only moves visible, managed test orders")
        return super().__call__(rpc, arguments)


def bind_clients(cfg, env, *, client_factory=GroupOrderRest):
    sessions = cfg.get("candidate_sessions")
    if not isinstance(sessions, dict) or not sessions:
        raise ValueError("Bind candidate identities to the test chat")
    expected = {}
    token_names = {}
    for actor, binding in sessions.items():
        if (not isinstance(actor, str) or not re.fullmatch(r"ou_[A-Za-z0-9_-]+", actor)
                or not isinstance(binding, dict) or set(binding) != {"guild_user_id", "token_env"}):
            raise ValueError("Invalid candidate identity binding")
        name = binding["token_env"]
        if not isinstance(name, str) or not re.fullmatch(r"IRIDESCENTLY_GUILD_CHAT_SESSION_[A-Z0-9_]+", name):
            raise ValueError("Use a dedicated candidate session environment name")
        try:
            expected[actor] = UUID(binding["guild_user_id"])
        except (AttributeError, TypeError, ValueError):
            raise ValueError("Invalid expected candidate identity UUID") from None
        token_names[actor] = name
    if len(expected) != len(set(expected.values())) or len(token_names) != len(set(token_names.values())):
        raise ValueError("Bind separate candidate identities and token slots")
    public_key = env.get("GUILD_CANDIDATE_PUBLISHABLE_KEY")
    clients = {actor: client_factory(cfg["endpoint"], public_key, env.get(name), env.get("IRIDESCENTLY_ENVIRONMENT"))
               for actor, name in token_names.items()}
    actual = {actor: client.verified_subject() for actor, client in clients.items()}
    if len(actual) != len(set(actual.values())):
        raise ValueError("One authenticated candidate account cannot be used by multiple Feishu senders")
    if actual != expected:
        raise ValueError("A candidate session does not match the bound identity")
    return clients


def verify_app(cfg, env, command, profile):
    result = subprocess.run(command("whoami", "--as", "bot"), env=env, check=True,
                            capture_output=True, encoding="utf-8", timeout=30)
    identity = json.loads(result.stdout)
    if (identity.get("brand"), identity.get("appId"), identity.get("profile"), identity.get("available")) != (
            "feishu", cfg["app_id"], profile, True):
        raise RuntimeError("CLI identity differs from the bound sandbox application")


def receive(event, chat_id, actor_clients):
    if not isinstance(event, dict):
        return None
    if (event.get("type"), event.get("sender_type"), event.get("message_type"), event.get("chat_id")) != (
            "im.message.receive_v1", "user", "text", chat_id):
        return None
    actor, message_id = event.get("sender_id", ""), event.get("message_id", "")
    if not re.fullmatch(r"ou_[A-Za-z0-9_-]+", actor) or not re.fullmatch(r"om_[A-Za-z0-9_-]+", message_id):
        raise ValueError("Invalid Feishu identity")
    if actor not in actor_clients:
        return None
    text = event.get("content")
    if not isinstance(text, str) or len(text) > 6000:
        return None
    for mention in event.get("mentions") or []:
        if not isinstance(mention, dict):
            continue
        for prefix in (mention.get("key"), "@" + str(mention.get("name", ""))):
            if (isinstance(prefix, str) and prefix and text.startswith(prefix)
                    and text[len(prefix):len(prefix) + 1].isspace()):
                text = text[len(prefix):].lstrip()
    text = normalize(text.strip())
    if not text.startswith("工单 "):
        return None
    data = json.loads(text[3:])
    if not isinstance(data, dict):
        raise ValueError("Expected a structured command")
    action = data.get("action")
    if action == "create":
        allowed = {"action", "title", "source", "target", "template", "due", "acceptance"}
        if not {"title", "source", "target"} <= data.keys() <= allowed:
            raise ValueError("Missing or unexpected creation fields")
        if not isinstance(data["title"], str) or not data["title"].startswith(MARKER):
            raise ValueError("Candidate group messages require the 【测试工单】 title prefix")
        fields = {f"p_{key}": data.get(key) for key in allowed - {"action"}}
        if any(value is not None and (not isinstance(value, str) or len(value) > 5000)
               for value in fields.values()):
            raise ValueError("Creation fields must be text")
        rpc = CREATE
    elif isinstance(action, str) and action in ACTIONS:
        if not {"id", "revision"} <= data.keys() <= {"action", "id", "revision", "note", "progress"}:
            raise ValueError("Missing or unexpected transition fields")
        fields = {f"p_{key}": data.get(key) for key in ("id", "revision", "action", "note", "progress")}
        if any(type(fields[f"p_{key}"]) is not int or fields[f"p_{key}"] < 1 for key in ("id", "revision")):
            raise ValueError("Invalid work order ID or revision")
        note, percent = fields["p_note"], fields["p_progress"]
        if note is not None and (not isinstance(note, str) or len(note) > 5000):
            raise ValueError("Invalid note")
        if percent is not None and (type(percent) is not int or not 0 <= percent <= 100):
            raise ValueError("Invalid progress")
        rpc = MOVE
    else:
        raise ValueError("Unknown work order action")
    fields["p_request"] = str(uuid5(NAMESPACE_URL, "feishu:" + chat_id + ":" + message_id))
    result = actor_clients[actor](rpc, fields)
    if type(result) is not int or result < 1:
        raise CandidateError("Candidate response did not confirm the action")
    if rpc == CREATE:
        return {"action": action, "id": result}
    return {"action": action, "id": fields["p_id"], "revision": result}


def send_receipt(event, result, env, command):
    message_id = event["message_id"]
    receipt_id = str(uuid5(NAMESPACE_URL, "feishu-reply:" + event["chat_id"] + ":" + message_id))
    subprocess.run(command("im", "+messages-reply", "--as", "bot", "--message-id", message_id,
                           "--reply-in-thread", "--idempotency-key", receipt_id,
                           "--text", reply(result, result.get("id"))),
                   env=env, check=True, capture_output=True, encoding="utf-8", timeout=30)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("config", type=Path, help="Private candidate mapping of Feishu users to separate token environment names")
    parser.add_argument("--bridge-dir", type=Path, required=True, help="Trusted local clone of the collaboration sandbox")
    parser.add_argument("--reply", action="store_true", help="Reply inside the originating test message thread")
    args = parser.parse_args()
    import sys
    sys.path.insert(0, str(args.bridge_dir.resolve(strict=True)))
    from gateway import PROFILE, cli_env, command

    cfg = json.loads(args.config.read_text(encoding="utf-8-sig"))
    chat_id = cfg["chat_id"]
    if not re.fullmatch(r"oc_[A-Za-z0-9_-]+", chat_id):
        raise ValueError("Expected a bound test chat")
    if not re.fullmatch(r"cli_[A-Za-z0-9_-]+", cfg["app_id"]):
        raise ValueError("Expected a bound Feishu application")
    clients = bind_clients(cfg, os.environ)
    # Both Feishu subprocesses receive the sandbox CLI profile without candidate website credentials.
    env = {name: value for name, value in cli_env().items()
           if not name.startswith("IRIDESCENTLY_GUILD_CHAT_SESSION_") and name != "GUILD_CANDIDATE_PUBLISHABLE_KEY"}
    verify_app(cfg, env, command, PROFILE)
    with subprocess.Popen(command("event", "consume", "im.message.receive_v1", "--as", "bot"),
                          stdout=subprocess.PIPE, encoding="utf-8", env=env) as child:
        try:
            for line in child.stdout:
                try:
                    event = json.loads(line)
                    result = receive(event, chat_id, clients)
                    if result is not None:
                        if args.reply:
                            try:
                                send_receipt(event, result, env, command)
                            except (OSError, subprocess.SubprocessError):
                                result["receipt"] = "unconfirmed"
                        print(json.dumps(result), flush=True)
                except (ValueError, TypeError, RecursionError) as failure:
                    print(json.dumps({"state": "rejected", "reason": type(failure).__name__}), flush=True)
        finally:
            child.terminate()
    if child.returncode:
        raise RuntimeError("Feishu event stream ended")


if __name__ == "__main__":
    main()
