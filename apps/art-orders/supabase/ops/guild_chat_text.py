"""Strict, human-readable Feishu work-order command format.

Returns the existing candidate gateway's typed JSON envelope. This is a parser,
not an authorization or execution layer. Never call an RPC directly from text.
"""
import json
import re
from datetime import date

PREFIX = "工单"
MARKER = "【测试工单】"
ACTIONS = {"发布": "publish", "认领": "claim", "进度": "progress",
           "交付": "submit", "验收": "accept", "退回": "return"}
CREATE_FIELDS = {"标题": "title", "需求组": "source", "制作组": "target",
                 "模板": "template", "截止日期": "due", "验收标准": "acceptance"}
MOVE_FIELDS = {"编号": "id", "版本": "revision", "说明": "note", "完成比例": "progress"}


def _positive(value):
    if not re.fullmatch(r"[1-9][0-9]{0,17}", value):
        raise ValueError("编号或版本必须为正整数")
    return int(value)


def parse_text(text):
    """Return a typed command or None for ordinary conversation / legacy JSON."""
    if not isinstance(text, str) or len(text) > 6000:
        raise ValueError("工单消息过长或格式错误")
    lines = text.strip().splitlines()
    if not lines:
        return None
    first = lines[0].strip()
    if not first.startswith(PREFIX + " "):
        return None
    verb = first[len(PREFIX):].strip()
    if verb.startswith("{"):
        return None  # keep existing JSON path unchanged
    if verb not in ("新建", *ACTIONS):
        raise ValueError("请使用新建、发布、认领、进度、交付、验收或退回")
    mapping = CREATE_FIELDS if verb == "新建" else MOVE_FIELDS
    fields = {}
    for line in lines[1:]:
        if not line.strip():
            continue
        match = re.fullmatch(r"\s*([^:：]+)[:：]\s*(.*?)\s*", line)
        if not match or match[1].strip() not in mapping:
            raise ValueError("请按中文字段模板填写；不支持的字段不会执行")
        key = mapping[match[1].strip()]
        if key in fields or not match[2] or len(match[2]) > 1000:
            raise ValueError("字段重复、为空或过长")
        fields[key] = match[2]
    if verb == "新建":
        if not {"title", "source", "target", "acceptance"} <= fields.keys():
            raise ValueError("新建需要标题、需求组、制作组和验收标准")
        if not fields["title"].startswith(MARKER):
            raise ValueError("候选环境仅接受【测试工单】")
        if "due" in fields:
            if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", fields["due"]):
                raise ValueError("截止日期使用 YYYY-MM-DD")
            date.fromisoformat(fields["due"])
        return {"action": "create", **fields}
    if not {"id", "revision"} <= fields.keys():
        raise ValueError("请填写工单编号和当前版本")
    action = ACTIONS[verb]
    permitted = {"id", "revision"}
    if action == "progress":
        permitted |= {"progress", "note"}
        if "progress" not in fields:
            raise ValueError("请填写完成比例")
    if action in ("submit", "return"):
        permitted.add("note")
        if "note" not in fields:
            raise ValueError("请填写交付内容或退回理由")
    if action == "accept":
        permitted.add("note")
    if not fields.keys() <= permitted:
        raise ValueError("该操作不允许这些字段")
    fields["id"] = _positive(fields["id"])
    fields["revision"] = _positive(fields["revision"])
    if "progress" in fields:
        if not re.fullmatch(r"(?:100|[0-9]{1,2})%?", fields["progress"]):
            raise ValueError("完成比例应为 0–100")
        fields["progress"] = int(fields["progress"].rstrip("%"))
    return {"action": action, **fields}


def normalize(text):
    """Convert only recognized Chinese commands to the existing JSON format."""
    command = parse_text(text)
    return text if command is None else PREFIX + " " + json.dumps(command, ensure_ascii=False)


def reply(result, order_id=None):
    """A successful gateway RPC result, never a substitute for confirmation."""
    if not isinstance(result, dict):
        raise ValueError("未收到已确认的操作结果")
    action = result.get("action")
    if action == "create" and type(result.get("id")) is int and result["id"] > 0:
        return f"测试工单已建立。编号：{result['id']}。请由有权限的成员查看并发布。"
    labels = {v: k for k, v in ACTIONS.items()}
    rev = result.get("revision")
    if action not in labels or type(rev) is not int or rev < 1 or type(order_id) is not int or order_id < 1:
        raise ValueError("未收到已确认的工单编号或版本")
    return f"测试工单 #{order_id}：{labels[action]}操作已确认。当前版本：{rev}。"
