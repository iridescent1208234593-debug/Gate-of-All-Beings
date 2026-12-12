from base64 import urlsafe_b64encode
import io
import json
import unittest
from unittest.mock import MagicMock, Mock, patch
from uuid import UUID

from guild_bridge_candidate import CandidateError
from guild_chat_commands import CREATE, MOVE, GroupOrderRest, bind_clients, receive, send_receipt, verify_app


ID1 = UUID("13bab459-46ce-40e0-b0c9-41ca7c95adc5")
ID2 = UUID("40cff44c-7bad-42c9-9f31-def4683f438f")
PUBLIC_KEY = "sb_publishable_fixturefixturefixture"


def token_for(slot):
    payload = {"role": "authenticated", "sub": slot}
    part = urlsafe_b64encode(json.dumps(payload).encode()).decode().rstrip("=")
    return f"header.{part}.signature"


def identity_config():
    slots = {"ou_lead": (ID1, "IRIDESCENTLY_GUILD_CHAT_SESSION_LEAD"),
             "ou_member": (ID2, "IRIDESCENTLY_GUILD_CHAT_SESSION_MEMBER")}
    config = {"endpoint": "http://127.0.0.1:12345",
              "candidate_sessions": {actor: {"guild_user_id": str(subject), "token_env": slot}
                                     for actor, (subject, slot) in slots.items()}}
    env = {"IRIDESCENTLY_ENVIRONMENT": "test", "GUILD_CANDIDATE_PUBLISHABLE_KEY": PUBLIC_KEY,
           **{slot: token_for(slot) for _, slot in slots.values()}}
    return config, env


def mock_opener(*payloads):
    opener = MagicMock()
    opener.open.side_effect = [io.BytesIO(json.dumps(payload).encode()) for payload in payloads]
    return opener


def message(actor, content):
    return {"type": "im.message.receive_v1", "sender_type": "user", "message_type": "text",
            "chat_id": "oc_test", "sender_id": actor, "message_id": "om_once", "content": content}


class ChatCommands(unittest.TestCase):
    def test_replays_keep_request_and_bind_to_sender(self):
        lead = Mock(return_value=51)
        member = Mock(return_value=2)
        actors = {"ou_lead": lead, "ou_member": member}
        event = message("ou_lead", '工单 {"action":"create","title":"【测试工单】校对","source":"台词","target":"配音"}')
        self.assertEqual(receive(event, "oc_test", actors), {"action": "create", "id": 51})
        receive(event, "oc_test", actors)
        self.assertEqual(lead.call_args_list[0], lead.call_args_list[1])
        self.assertEqual(lead.call_args.args[0], CREATE)
        move = message("ou_member", '工单 {"action":"claim","id":51,"revision":1}')
        self.assertEqual(receive(move, "oc_test", actors), {"action": "claim", "id": 51, "revision": 2})
        self.assertEqual(member.call_args.args[0], MOVE)

    def test_noise_unmapped_and_non_candidate_creation(self):
        client = Mock()
        actors = {"ou_lead": client}
        template = '工单 {"action":"create","title":"正式","source":"台词","target":"配音"}'
        self.assertIsNone(receive(message("ou_guest", template), "oc_test", actors))
        self.assertIsNone(receive(message("ou_lead", "普通群消息"), "oc_test", actors))
        self.assertIsNone(receive(message("ou_lead", template), "oc_other", actors))
        with self.assertRaises(ValueError):
            receive(message("ou_lead", template), "oc_test", actors)
        client.assert_not_called()


    def test_chinese_progress_with_bot_mention(self):
        actor = Mock(return_value=7)
        event = message("ou_test", "@_user_1 工单 进度\n编号：51\n版本：6\n完成比例：40%\n说明：第一段已录制")
        event["mentions"] = [{"key": "@_user_1"}]
        result = receive(event, "oc_test", {"ou_test": actor})
        self.assertEqual(result, {"action": "progress", "id": 51, "revision": 7})
        rpc, fields = actor.call_args.args
        self.assertEqual(rpc, MOVE)
        self.assertEqual((fields["p_id"], fields["p_revision"], fields["p_note"], fields["p_progress"]),
                         (51, 6, "第一段已录制", 40))

    def test_distinct_tokens_for_same_verified_subject_are_rejected(self):
        cfg, env = identity_config()
        client_factory = Mock(side_effect=[Mock(**{"verified_subject.return_value": ID1}),
                                          Mock(**{"verified_subject.return_value": ID1})])
        with self.assertRaisesRegex(ValueError, "multiple Feishu senders"):
            bind_clients(cfg, env, client_factory=client_factory)
        self.assertNotEqual(client_factory.call_args_list[0].args[2], client_factory.call_args_list[1].args[2])

    def test_sessions_must_match_private_binding(self):
        cfg, env = identity_config()
        clients = {"ou_lead": Mock(**{"verified_subject.return_value": ID1}),
                   "ou_member": Mock(**{"verified_subject.return_value": ID2})}
        self.assertEqual(bind_clients(cfg, env, client_factory=Mock(side_effect=list(clients.values()))), clients)
        with self.assertRaisesRegex(ValueError, "does not match"):
            bind_clients(cfg, env, client_factory=Mock(side_effect=list(reversed(clients.values()))))

    def test_candidate_auth_verifies_identity_before_trust(self):
        client = GroupOrderRest("http://127.0.0.1:12345", PUBLIC_KEY, token_for("unused"), "test")
        signer_result = {"id": str(ID1), "role": "authenticated", "is_anonymous": False}
        client._opener = mock_opener(signer_result)
        self.assertEqual(client.verified_subject(), ID1)
        request = client._opener.open.call_args.args[0]
        self.assertEqual((request.full_url, request.method), ("http://127.0.0.1:12345/auth/v1/user", "GET"))
        self.assertEqual(request.get_header("Authorization"), "Bearer " + token_for("unused"))
        client._opener = mock_opener({**signer_result, "is_anonymous": True})
        with self.assertRaisesRegex(CandidateError, "regular authenticated"):
            client.verified_subject()

    def test_move_guards_title_before_rpc(self):
        client = GroupOrderRest("http://127.0.0.1:12345", PUBLIC_KEY, token_for("unused"), "candidate")
        case = {"id": 51, "title": "普通工单", "created_by": str(ID1)}
        args = {"p_id": 51}
        for denied in ([], [case], [{**case, "title": "【测试工单】旧工单", "created_by": None}]):
            client._opener = mock_opener(denied)
            with self.assertRaisesRegex(CandidateError, "test orders"):
                client(MOVE, args)
            self.assertEqual(client._opener.open.call_count, 1)
        client._opener = mock_opener([{**case, "title": "【测试工单】可交付"}], 2)
        self.assertEqual(client(MOVE, args), 2)
        reads, writes = (call.args[0] for call in client._opener.open.call_args_list)
        self.assertEqual((reads.method, writes.method), ("GET", "POST"))
        self.assertTrue(writes.full_url.endswith("/rpc/" + MOVE))

    def test_feishu_app_and_receipt_use_explicit_env_and_reply_to_original_message(self):
        cfg = {"app_id": "cli_test"}
        env = {"LARKSUITE_CLI_CONFIG_DIR": "test-path"}
        command = lambda *args: ["lark-cli", *args]
        event = message("ou_lead", "sample")
        with patch("guild_chat_commands.subprocess.run") as run:
            run.return_value.stdout = '{"brand":"feishu","appId":"cli_test","profile":"candidate","available":true}'
            verify_app(cfg, env, command, "candidate")
            self.assertEqual(run.call_args.kwargs["env"], env)
            send_receipt(event, {"action": "publish", "id": 51, "revision": 2}, env, command)
            sent = run.call_args
            send_receipt(event, {"action": "publish", "id": 51, "revision": 2}, env, command)
            self.assertEqual(sent, run.call_args)
            argv = sent.args[0]
            self.assertIn("--reply-in-thread", argv)
            self.assertEqual(argv[argv.index("--message-id") + 1], "om_once")
            self.assertIn("当前版本：2", argv[-1])
            self.assertEqual(sent.kwargs["env"], env)


if __name__ == "__main__":
    unittest.main()
