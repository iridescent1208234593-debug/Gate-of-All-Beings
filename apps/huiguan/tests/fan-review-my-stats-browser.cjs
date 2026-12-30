// Personal review stats in a real browser: self-only scope, polling pause, manual refresh, mobile width.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');

async function run(browser) {
  const html = fs.readFileSync(path.join(__dirname, '../fan.html'), 'utf8');
  const origin = 'http://127.0.0.1:5198';
  const item = id => ({ id, name: `设表 ${id}`, code: `T-${id}`, review_version: `v${id}`, image_data: '/t.png', art_source: 'human' });
  const contexts = [], errors = [];
  let statsGets = 0, queueGets = 0, pending = [item(11), item(12), item(13)];
  let slowWeek = null;
  const ledger = { A: { review_count: 0, approve_count: 0, reject_count: 0 }, B: { review_count: 0, approve_count: 0, reject_count: 0 } };

  function statsBody(who, period) {
    const base = ledger[who];
    const filtered = period === 'all' ? base : { review_count: 0, approve_count: 0, reject_count: 0 };
    return {
      period, ...filtered,
      approve_rate: filtered.review_count ? filtered.approve_count / filtered.review_count : null,
      card_count: filtered.review_count,
      since: null, tracked_since: filtered.review_count ? '2026-12-30T08:00:00+08:00' : null,
      today: { ...base, card_count: base.review_count,
        approve_rate: base.review_count ? base.approve_count / base.review_count : null },
    };
  }

  async function openReviewer(who, viewport) {
    const context = await browser.newContext({ viewport });
    contexts.push(context);
    await context.addInitScript(() => {
      window.RFX = { load: async () => {}, toast() {} };
    });
    await context.route('**/*', async route => {
      const req = route.request(), url = new URL(req.url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/user') return json({ logged_in: true, can_review_fan: true, is_admin: false });
      if (url.pathname === '/api/fan/review/queue') {
        queueGets++;
        return json({ characters: who === 'B' ? [] : pending, total: who === 'B' ? 0 : pending.length, counts: {} });
      }
      if (url.pathname === '/api/fan/review/my-stats') {
        statsGets++;
        if (who === 'B' && url.searchParams.get('period') === '7d') await slowWeek;
        return json(statsBody(who, url.searchParams.get('period') || 'all'));
      }
      if (url.pathname === '/api/fan/review/decide') {
        const body = req.postDataJSON();
        pending = pending.filter(c => c.id !== body.id);
        ledger[who].review_count++;
        if (body.decision === 'approve') ledger[who].approve_count++;
        else ledger[who].reject_count++;
        return json({ ok: true, id: body.id, review_status: body.decision === 'approve' ? 'approved' : 'rejected' });
      }
      if (url.pathname.startsWith('/api/')) return json({ characters: [], counts: { art: 0, text: 0, ai: 0 }, total: 0 });
      if (url.pathname === '/fan.html') return route.fulfill({ contentType: 'text/html', body: html });
      return route.fulfill({ contentType: 'text/javascript', body: '' });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(10000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(origin + '/fan.html');
    await page.waitForFunction(() => !document.querySelector('#reviewDesk').hidden && !document.querySelector('#reviewRefresh').disabled);
    return page;
  }

  try {
    const a = await openReviewer('A', { width: 1280, height: 900 });
    const b = await openReviewer('B', { width: 390, height: 844 });

    // Before any decision: cards show dash for rate, not 0%.
    await a.locator('#reviewStatsTab').click();
    await a.waitForFunction(() => document.querySelector('#myStatsStatus').textContent.includes('已更新'));
    assert.equal(await a.locator('#myStatsRate').textContent(), '—');
    await a.locator('#reviewQueueTab').click();

    // A approves #11 and rejects #12.
    await a.locator('[data-approve="11"]').click();
    await a.locator('#modalOk').click();
    await a.waitForFunction(() => !document.querySelector('[data-review="11"]'));
    await a.locator('[data-reject="12"]').click();
    await a.locator('#modalInput').fill('请补充设定');
    await a.locator('#modalOk').click();
    await a.waitForFunction(() => !document.querySelector('[data-review="12"]'));

    await a.locator('#reviewStatsTab').click();
    await a.waitForFunction(() => document.querySelector('#myStatsTotal').textContent === '2');
    assert.match(await a.textContent('#myStatsSummary'), /今日：2 次（通过 1 · 拒绝 1）/);
    assert.equal(await a.locator('#myStatsApprove').textContent(), '1');
    assert.equal(await a.locator('#myStatsReject').textContent(), '1');
    assert.equal(await a.locator('#myStatsRate').textContent(), '50.0%');

    async function checkStatsLayout(page, columns) {
      const cards = await page.locator('.review-stat-card').evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
      assert.equal(cards.length, 4);
      assert.equal(cards.filter(y => y === cards[0]).length, columns);
      const divider = await page.locator('.review-stats-divider').boundingBox();
      const grid = await page.locator('.review-stats-cards').boundingBox();
      assert.equal(divider.width, grid.width);
      assert.equal(divider.x, grid.x);
    }
    await checkStatsLayout(a, 4);

    // B only sees B's own numbers (zero), even though A just reviewed two.
    await b.locator('#reviewStatsTab').click();
    await b.waitForFunction(() => document.querySelector('#myStatsStatus').textContent.includes('已更新'));
    assert.equal(await b.locator('#myStatsTotal').textContent(), '0');
    assert.equal(await b.locator('#myStatsRate').textContent(), '—');
    await checkStatsLayout(b, 2);
    const overflow = await b.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
    assert.equal(overflow, false, 'stats panel does not overflow horizontally at 390px mobile width');

    // Opening stats tab pauses 5s queue polling.
    const qBefore = queueGets;
    await new Promise(resolve => setTimeout(resolve, 5500));
    assert.equal(queueGets, qBefore, 'queue polling paused while viewing my stats');

    // Rapid clicks on refresh are guarded; two separate users refreshing concurrently both succeed.
    await Promise.all([a.locator('#myStatsRefresh').click(), b.locator('#myStatsRefresh').click()]);
    await a.waitForFunction(() => document.querySelector('#myStatsStatus').textContent.includes('已更新'));
    await b.waitForFunction(() => document.querySelector('#myStatsStatus').textContent.includes('已更新'));
    assert.equal(await a.locator('#myStatsTotal').textContent(), '2');
    assert.equal(await b.locator('#myStatsTotal').textContent(), '0');

    // Hold a mobile request open while the reviewer selects a different range.
    let release;
    slowWeek = new Promise(resolve => { release = resolve; });
    const started = b.waitForRequest(req => req.url().endsWith('/my-stats?period=7d'));
    await b.selectOption('#myStatsPeriod', '7d');
    await started;
    await b.selectOption('#myStatsPeriod', '30d');
    release();
    await b.waitForFunction(() => document.querySelector('#myStatsLabelTotal').textContent === '近 30 天审核');
    assert.equal(await b.inputValue('#myStatsPeriod'), '30d');

    // Back to queue view: polling resumes and pending items show A's remaining #13.
    await a.locator('#reviewQueueTab').click();
    await a.waitForFunction(() => document.querySelectorAll('[data-review]').length === 1);
    assert.ok(queueGets > qBefore, 'queue polling resumes after returning to queue tab');

    // Another session finishes a review while this reviewer is on the queue.
    ledger.A.review_count++;
    ledger.A.approve_count++;
    await a.locator('#reviewStatsTab').click();
    await a.waitForFunction(() => document.querySelector('#myStatsTotal').textContent === '3');
    assert.equal(await a.textContent('#myStatsRate'), '66.7%');

    // Ordinary logged-in user without review permission gets no review desk or stats request.
    const guestCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
    contexts.push(guestCtx);
    let guestStatsGets = 0;
    await guestCtx.route('**/*', async route => {
      const url = new URL(route.request().url());
      const json = (body, status = 200) => route.fulfill({ status, contentType: 'application/json', body: JSON.stringify(body) });
      if (url.pathname === '/api/user') return json({ logged_in: true, can_review_fan: false, is_admin: false });
      if (url.pathname === '/api/fan/review/my-stats') { guestStatsGets++; return json({}, 403); }
      if (url.pathname.startsWith('/api/')) return json({ characters: [], total: 0, counts: {} });
      if (url.pathname === '/fan.html') return route.fulfill({ contentType: 'text/html', body: html });
      return route.fulfill({ contentType: 'text/javascript', body: '' });
    });
    const guest = await guestCtx.newPage();
    await guest.goto(origin + '/fan.html');
    await guest.waitForFunction(() => document.querySelector('#reviewDesk') && document.querySelector('#reviewDesk').hidden && document.querySelector('#myGrid'));
    assert.equal(await guest.locator('#reviewDesk').isVisible(), false, 'review desk stays hidden for non-reviewers');
    assert.equal(guestStatsGets, 0, 'non-reviewers never trigger stats requests');

    assert.deepEqual(errors, []);
    console.log('PASS my review stats browser: self-only, approve/reject flow, mobile width, polling pause, concurrent refresh, non-reviewer hidden');
  } finally {
    await Promise.all(contexts.map(context => context.close()));
  }
}

module.exports = run;
if (require.main === module) {
  (async () => {
    const browser = await chromium.launch({ headless: true });
    try { await run(browser); } finally { await browser.close(); }
  })().catch(error => { console.error(error); process.exitCode = 1; });
}
