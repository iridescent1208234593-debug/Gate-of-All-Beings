const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const { PGlite } = require(process.env.PGLITE_PATH || "@electric-sql/pglite");

const run = "468c3c06-d125-4fcc-baaf-cce55edbf93d";
const operator = "00000000-0000-4000-8000-000000000001";
const outsider = "00000000-0000-4000-8000-000000000002";
const admin = "00000000-0000-4000-8000-000000000003";
const marker = "collab-bridge-canary:" + run;

test("bound ordinary UID gets atomic candidate-only title access", async () => {
    const db = await PGlite.create();
    try {
        for (const file of [
            "../../tests/sql/supabase-stub.sql", "../schema.sql", "../026_guild_account_links.sql",
            "../027_collaboration_orders.sql", "../028_guild_work_order_lifecycle.sql",
            "../029_work_order_bridge_candidate.sql",
        ]) {
            await db.exec(fs.readFileSync(path.join(__dirname, file), "utf8")
                .replace(/(?:create|alter) publication[^;]+;/g, "")
                .replace("create extension pgcrypto schema extensions;", ""));
        }
        for (const id of [operator, outsider, admin])
            await db.query("insert into auth.users(id) values($1)", [id]);
        await db.query("update guild_profiles set active = true, role = case when id = $1 then 'admin' else 'artist' end", [admin]);
        await db.query("insert into guild_work_orders(source_key,title) values ($1,'fixture'),('wps-task:private','private')", [marker]);
        await db.query("insert into guild_bridge_private.work_order_bindings values ($1,1,$2)", [run, operator]);

        async function login(id, role = "authenticated") {
            await db.exec("reset role");
            await db.query("select set_config('request.jwt.claim.sub',$1,false)", [id || ""]);
            await db.exec("set role " + role);
        }
        const read = (id = 1, runId = run) => db.query("select * from guild_read_bridge_work_order($1,$2)", [runId, id]);
        const update = (version, title = "new candidate", id = 1) =>
            db.query("select * from guild_update_bridge_work_order_title($1,$2,$3,$4)", [run, id, version, title]);

        for (const id of [outsider, admin]) {
            await login(id);
            assert.equal((await read()).rows.length, 0);
            await assert.rejects(() => update("1"), {code: "42501"});
        }
        await login(null, "anon");
        await assert.rejects(() => read(), {code: "42501"});
        await login(operator, "service_role");
        await assert.rejects(() => read(), {code: "42501"});
        await login(operator);
        const initial = (await read()).rows[0];
        assert.equal(initial.title, "fixture");
        assert.equal(initial.source_key, marker);
        assert.equal((await read(2)).rows.length, 0);
        assert.equal((await read(1, outsider)).rows.length, 0);
        await assert.rejects(() => update(initial.version, "private change", 2), {code: "42501"});
        await assert.rejects(() => update(initial.version, " "), {code: "22023"});
        await assert.rejects(() => db.exec("update guild_work_orders set title = 'bypass'"), {code: "42501"});
        await assert.rejects(() => db.exec("select * from guild_bridge_private.work_order_bindings"), {code: "42501"});

        await login(admin);
        await db.query("select guild_save_work_order(1,'website revision',null,null,'')");
        await login(operator);
        await assert.rejects(() => update(initial.version), {code: "PT409"});
        const fresh = (await read()).rows[0];
        const updated = (await update(fresh.version)).rows[0];
        assert.equal(updated.title, "new candidate");
        assert.notEqual(updated.version, fresh.version);
        assert.deepEqual((await read()).rows, [updated]);
        await assert.rejects(() => update(fresh.version), {code: "PT409"});

        await db.exec("reset role");
        assert.equal((await db.query("select title from guild_work_orders where id=2")).rows[0].title, "private");
        await db.exec("update guild_work_orders set acceptance='real work' where id=1");
        await login(operator);
        assert.equal((await read()).rows.length, 0);
        await assert.rejects(() => update(updated.version), {code: "PT409"});
    } finally {
        await db.close();
    }
});
