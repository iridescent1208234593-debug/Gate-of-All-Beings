import test from "node:test";
import assert from "node:assert/strict";
import { entry, validateItems } from "../project.mjs";

test("item edits preserve the journal schema and reject unsupported data", () => {
  const record = { name:"测试物品", max_stack_size:1000000 };
  assert.deepEqual(validateItems({test_item:record}), {test_item:record});
  for (const max_stack_size of [0, -1, 1.5, 1000001, "5"]) {
    assert.throws(() => validateItems({test_item:{...record,max_stack_size}}));
  }
  assert.throws(() => validateItems({test_item:{...record,custom:true}}));
});

test("members see issues, review, integration and release as separate states", () => {
  const row = {number: 12, state: "closed", title: "fix(cards): 修正费用", base: {ref:"master"}};
  assert.equal(entry("issues", {...row, pull_request:{}}), null);
  assert.equal(entry("issues", row).status, "已关闭");
  assert.equal(entry("pulls", row).status, "已关闭，未合入");
  const merged = entry("pulls", {...row, merged_at:"2026-12-01"});
  assert.equal(merged.status, "已合入主线");
  assert.equal(merged.title, "修复（众生牌录） · 修正费用");
  assert.equal(entry("issues", {...row,title:"feat(shared-ui): 调整手机入口"}).title, "新增（通用界面） · 调整手机入口");
  assert.equal(entry("issues", {...row,title:"原始标题"}).title, "原始标题");
  assert.match(merged.url, /Gate-of-All-Beings\/pull\/12$/);
  assert.equal(entry("releases", {draft:true, tag_name:"test"}), null);
  assert.equal(entry("releases", {tag_name:"v1", prerelease:true}).status, "试用版本");
});
