const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { PGlite } = require(process.env.PGLITE_PATH || "@electric-sql/pglite");

const uuid = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const [admin, lead, reviewer, member, peer, outsider, unassigned] = Array.from({ length: 7 }, (_, i) => uuid(i + 1));
const audit = "order_id, revision, action, actor, note, progress, status, created_at";

async function database() {
  const db = await PGlite.create();
  const read = (file) => fs.readFileSync(path.join(__dirname, file), "utf8")
    .replace(/(?:create|alter) publication[^;]+;/g, "")
    .replace("create extension pgcrypto schema extensions;", "");
  for (const file of ["sql/supabase-stub.sql", "../supabase/schema.sql",
                      "../supabase/026_guild_account_links.sql", "../supabase/027_collaboration_orders.sql"]) {
    await db.exec(read(file));
  }
  for (const id of [admin, lead, reviewer, member, peer, outsider, unassigned]) {
    await db.query("insert into auth.users(id) values($1)", [id]);
    await db.query("insert into guild_account_links(guild_user_id, kind, uid) values($1, 'local', $2)", [id, id]);
  }
  await db.query("update guild_profiles set active=true, role='admin' where id=$1", [admin]);
  await db.exec(`
    insert into guild_groups values ('writing', 'active'), ('voice', 'active'), ('stage', 'active');
    insert into guild_work_orders(source_key, title, source_group, target_group, acceptance)
      values ('import:fixture', 'old draft', 'writing', 'voice', 'confirmed');
    insert into guild_tasks(title,category,brief,points) values ('existing art','art','brief',5);
  `);
  for (const [group, id, isLead] of [["writing", lead, true], ["writing", reviewer, true],
                                    ["voice", member, false], ["voice", peer, true], ["stage", outsider, true], ["stage", reviewer, true]]) {
    await db.query("insert into guild_group_members values($1,$2,$3)", [group, id, isLead]);
  }
  await db.exec(read("../supabase/028_guild_work_order_lifecycle.sql"));
  await db.exec(`
    insert into guild_group_order_templates values
      ('writing-1', 'writing', '对白交接', '音频与稿件', '逐句校对'),
      ('voice-1', 'voice', '台词初录', '初录音频', '试听通过'),
      ('stage-1', 'stage', '场景预演', '预览记录', '执行流程完整');
  `);
  return db;
}

function queries(db) {
  async function login(id, role = "authenticated") {
    await db.exec("reset role");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || ""]);
    await db.exec("set role " + role);
  }
  async function rows(sql, args) {
    return (await db.query(sql, args)).rows;
  }
  async function create({ request, source = "writing", target = "voice", template = "writing-1",
                          title = "测试工单", due = "2026-12-20T09:30:00+08:00", acceptance = "" }) {
    return (await rows("select guild_create_group_order($1,$2,$3,$4,$5,$6,$7) as id",
      [title, source, target, template, due, acceptance, uuid(request)]))[0].id;
  }
  async function move(id, revision, action, request, note = null, progress = null) {
    return (await rows("select guild_move_group_order($1,$2,$3,$4,$5,$6) as revision",
      [id, revision, action, note, progress, uuid(request)]))[0].revision;
  }
  const history = (id) => rows(`select ${audit} from guild_group_order_events where order_id=$1 order by revision`, [id]);
  const order = (id) => rows("select * from guild_work_orders where id=$1", [id]);
  const deny = (run) => assert.rejects(run, { code: "42501" });
  const invalid = (run) => assert.rejects(run, { code: "22023" });
  return { login, rows, create, move, history, order, deny, invalid };
}

test("cross-group order is scoped, versioned, auditable, and isolated from artwork and imported drafts", async () => {
  const db = await database();
  const { login, rows, create, move, history, order, deny, invalid } = queries(db);
  try {
    await login("", "anon");
    await deny(() => create({ request: 100 }));
    await deny(() => rows("select id from guild_group_order_templates"));
    await deny(() => rows(`select ${audit} from guild_group_order_events`));

    await login(unassigned);
    await deny(() => create({ request: 100 }));
    assert.deepEqual(await rows("select id from guild_group_order_templates"), []);
    assert.deepEqual(await rows("select id from guild_work_orders"), []);

    await login(lead);
    assert.deepEqual(await rows("select id from guild_group_order_templates"), [{ id: "writing-1" }]);
    await invalid(() => create({ request: 100, template: "voice-1" }));
    await invalid(() => create({ request: 100, target: "missing" }));
    await invalid(() => create({ request: 100, template: null, acceptance: "\n\t " }));
    await invalid(() => create({ request: 100, title: "\n\t " }));
    const id = await create({ request: 100 });
    assert.equal(await create({ request: 100, due: "2026-12-20T01:30:00Z" }), id);
    await assert.rejects(() => create({ request: 100, title: "different" }), { code: "23505" });
    const [draft] = await order(id);
    assert.equal(draft.acceptance, "逐句校对");
    assert.equal(draft.template_id, "writing-1");
    assert.equal(draft.created_by, lead);
    assert.equal(draft.revision, 1);
    assert.equal(draft.status, "draft");
    assert.equal(draft.due_at.toISOString(), "2026-12-20T01:30:00.000Z");
    await deny(() => rows("select request_id, input from guild_group_order_events"));
    await deny(() => rows("update guild_group_order_events set note='forged'"));

    await login(member);
    assert.equal((await rows("select guild_member() active"))[0].active, false);
    assert.deepEqual(await order(id), []);
    assert.deepEqual(await history(id), []);
    await deny(() => move(id, 1, "claim", 101));

    await login(admin);
    assert.equal((await order(1))[0].source_key, "import:fixture");
    assert.equal((await order(1))[0].created_by, null);
    await rejectLegacyMutation(id, rows);
    await deny(() => move(id, 1, "publish", 101));
    await rows("select guild_save_work_order(1, 'legacy edited', 'writing', 'voice', 'still legacy')");
    await rows("select guild_advance_work_order(1, 'ready', '')");

    await login(reviewer);
    assert.equal((await order(id))[0].status, "draft");
    assert.equal(await move(id, 1, "publish", 101), 2);
    await deny(() => move(id, 2, "claim", 102));

    await login(outsider);
    assert.deepEqual(await order(id), []);
    assert.deepEqual(await history(id), []);
    await deny(() => move(id, 2, "claim", 102));

    await login(member);
    assert.equal((await order(id))[0].status, "ready");
    assert.equal((await history(id))[0].note, "音频与稿件");
    assert.equal(await move(id, 2, "claim", 102), 3);
    assert.equal(await move(id, 2, "claim", 102), 3);
    await invalid(() => move(id, 3, "progress", 103, "", 101));
    assert.equal(await move(id, 3, "progress", 103, "已录制半数", 50), 4);
    await assert.rejects(() => move(id, 3, "progress", 103, "different", 50), { code: "23505" });
    await invalid(() => move(id, 4, "submit", 104, "\n\t "));
    assert.equal(await move(id, 4, "submit", 104, "v1 audio"), 5);
    assert.equal(await move(id, 2, "claim", 102), 3);
    assert.equal(await move(id, 3, "progress", 103, "已录制半数", 50), 4);
    assert.deepEqual((await history(id)).map((entry) => entry.action),
      ["create", "publish", "claim", "progress", "submit"]);

    await login(peer);
    await assert.rejects(() => move(id, 2, "claim", 105), { code: "40001" });
    await deny(() => move(id, 5, "progress", 105, "", 40));
    await deny(() => move(id, 5, "accept", 105));
    await rows("select guild_advance_work_order(1, 'active', '')");
    await rows("select guild_advance_work_order(1, 'review', 'legacy handoff')");

    await login(lead);
    await invalid(() => move(id, 5, "return", 105));
    assert.equal(await move(id, 5, "return", 105, "请重录第二段"), 6);
    await rows("select guild_advance_work_order(1, 'done', '')");

    await login(member);
    assert.equal((await order(id))[0].assignee, member);
    assert.equal((await order(id))[0].review_note, "请重录第二段");
    assert.equal(await move(id, 6, "progress", 106, null, 80), 7);
    assert.equal(await move(id, 7, "submit", 107, "v2 audio"), 8);

    await login(reviewer);
    assert.equal(await move(id, 8, "accept", 108, "通过"), 9);
    const [completed] = await order(id);
    assert.equal(completed.status, "done");
    assert.equal(completed.progress, 100);
    assert.equal(completed.deliverable, "v2 audio");
    assert.deepEqual((await history(id)).map(({ revision, action }) => [revision, action]), [
      [1, "create"], [2, "publish"], [3, "claim"], [4, "progress"], [5, "submit"],
      [6, "return"], [7, "progress"], [8, "submit"], [9, "accept"]
    ]);
    assert.equal((await order(1))[0].status, "done");
    assert.deepEqual(await rows("select * from guild_tasks"), []);

    await login(admin);
    assert.deepEqual(await rows("select title, points from guild_tasks"), [{ title: "existing art", points: 5 }]);
    assert.deepEqual(await rows("select task_id from guild_awards"), []);
  } finally {
    await db.close();
  }
});

async function rejectLegacyMutation(id, rows) {
  await assert.rejects(() => rows("select guild_save_work_order($1, 'old path', 'writing', 'voice', 'bypass')", [id]),
    /仅可编辑草稿/);
  await assert.rejects(() => rows("select guild_advance_work_order($1, 'ready', '')", [id]), /工单不可操作/);
  await assert.rejects(() => rows("update guild_work_orders set status='done' where id=$1", [id]), { code: "42501" });
}

test("same-group handoff requires another lead and revocation preserves its full history", async () => {
  const db = await database();
  const { login, rows, create, move, history, order, deny } = queries(db);
  try {
    await login(outsider);
    const id = await create({ request: 200, source: "stage", target: "stage", template: "stage-1", due: null });
    assert.equal(await move(id, 1, "publish", 201), 2);
    assert.equal(await move(id, 2, "claim", 202), 3);
    assert.equal(await move(id, 3, "submit", 203, "交付"), 4);
    await deny(() => move(id, 4, "accept", 204));
    await deny(() => move(id, 4, "return", 204, "修改"));
    await login(reviewer);
    assert.equal(await move(id, 4, "accept", 204), 5);

    await db.exec("reset role");
    await db.query("delete from guild_account_links where guild_user_id=$1", [outsider]);
    await login(outsider);
    assert.deepEqual(await history(id), []);
    await deny(() => move(id, 2, "claim", 202));

    await db.exec("reset role");
    await db.exec(fs.readFileSync(path.join(__dirname, "../supabase/ops/pause_group_order_writes.sql"), "utf8"));
    await login(reviewer);
    await deny(() => move(id, 4, "accept", 204));
    await deny(() => create({ request: 205 }));
    assert.equal((await order(id))[0].status, "done");
    assert.equal((await history(id)).length, 5);
    await login(admin);
    assert.equal((await order(1))[0].source_key, "import:fixture");
    await rows("select guild_save_work_order(1, 'legacy after pause', 'writing', 'voice', 'still legacy')");
    assert.equal((await order(1))[0].title, "legacy after pause");
  } finally {
    await db.close();
  }
});


test("each candidate group completes a full handoff and ordinary members keep private drafts", async () => {
  const db = await database();
  const { login, rows, create, move, history, order, deny } = queries(db);
  try {
    await rows("insert into guild_group_members values('voice',$1,false)", [unassigned]);
    for (const [source, target, author, publisher, assignee, request] of [
      ["writing", "voice", lead, lead, member, 300],
      ["voice", "stage", member, peer, outsider, 310],
      ["stage", "writing", outsider, outsider, lead, 320],
    ]) {
      await login(author);
      const id = await create({ source, target, template: `${source}-1`, request });
      assert.equal((await order(id))[0].created_by, author);
      assert.deepEqual((await history(id)).map(({ action }) => action), ["create"]);

      if (author !== publisher) {
        await deny(() => move(id, 1, "publish", request + 1));
        await login(unassigned);
        assert.deepEqual(await order(id), []);
        assert.deepEqual(await history(id), []);
        await deny(() => move(id, 1, "publish", request + 1));
      }
      await login(assignee);
      assert.deepEqual(await order(id), []);
      await login(publisher);
      assert.equal(await move(id, 1, "publish", request + 1), 2);
      await login(assignee);
      assert.equal(await move(id, 2, "claim", request + 2), 3);
      assert.equal(await move(id, 3, "progress", request + 3, "一半完成", 50), 4);
      assert.equal(await move(id, 4, "submit", request + 4, "已交付"), 5);
      await login(publisher);
      assert.equal(await move(id, 5, "return", request + 5, "请补结果"), 6);
      await login(assignee);
      assert.equal(await move(id, 6, "submit", request + 6, "已补结果"), 7);
      await login(publisher);
      assert.equal(await move(id, 7, "accept", request + 7), 8);
      assert.equal((await order(id))[0].status, "done");
      assert.deepEqual((await history(id)).map(({ action }) => action),
        ["create", "publish", "claim", "progress", "submit", "return", "submit", "accept"]);
    }
  } finally {
    await db.close();
  }
});
