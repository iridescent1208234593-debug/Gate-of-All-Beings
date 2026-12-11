import json
import unittest

from guild_chat_text import normalize, parse_text, reply


class GuildChatTextTests(unittest.TestCase):
    def test_create(self):
        message = "工单 新建\n标题：【测试工单】台词校对\n需求组：文案组\n制作组：配音组\n截止日期：2026-12-15\n验收标准：核对全部台词"
        expected = {"action": "create", "title": "【测试工单】台词校对",
                    "source": "文案组", "target": "配音组", "due": "2026-12-15",
                    "acceptance": "核对全部台词"}
        self.assertEqual(parse_text(message), expected)
        self.assertEqual(json.loads(normalize(message)[3:]), expected)

    def test_lifecycle(self):
        for verb, action in (("发布", "publish"), ("认领", "claim"), ("验收", "accept")):
            self.assertEqual(parse_text(f"工单 {verb}\n编号：51\n版本：2"),
                             {"action": action, "id": 51, "revision": 2})
        self.assertEqual(parse_text("工单 进度\n编号：51\n版本：3\n完成比例：70%\n说明：完成初稿")["progress"], 70)
        for verb, action in (("交付", "submit"), ("退回", "return")):
            self.assertEqual(parse_text(f"工单 {verb}\n编号：51\n版本：4\n说明：检查台词")["action"], action)

    def test_ignores_chat_and_preserves_legacy(self):
        for text in ("群内普通聊天", '工单 {"action":"claim","id":1,"revision":1}'):
            self.assertIsNone(parse_text(text))
            self.assertEqual(normalize(text), text)

    def test_rejects_invalid_or_spoofed(self):
        for text in (
            "工单 新建\n标题：正式单\n需求组：A\n制作组：B\n验收标准：检查",
            "工单 认领\n编号：1\n版本：1\n身份：管理员",
            "工单 认领\n编号：1\n编号：2\n版本：1",
            "工单 认领\n编号：1\n版本：0",
            "工单 进度\n编号：1\n版本：1\n完成比例：101",
            "工单 退回\n编号：1\n版本：1",
            "工单 新建\n标题：【测试工单】新建\n需求组：A\n制作组：B\n验收标准：检查\n截止日期：2026-02-30",
        ):
            with self.subTest(text=text), self.assertRaises(ValueError):
                parse_text(text)

    def test_only_confirmed_replies(self):
        self.assertIn("编号：51", reply({"action": "create", "id": 51}))
        self.assertIn("当前版本：3", reply({"action": "claim", "revision": 3}, 51))
        with self.assertRaises(ValueError):
            reply({"action": "claim", "revision": 3})
        with self.assertRaises(ValueError):
            reply({"action": "create", "id": False})


if __name__ == "__main__":
    unittest.main()
