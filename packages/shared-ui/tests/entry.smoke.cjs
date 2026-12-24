// Use real entry markup and scripts. All account, service and module requests are fixtures.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const root = path.resolve(__dirname, '../../..');
const origin = 'https://entries.test';
const portal = require('../../../apps/shell/portal.json');
const links = portal.links.filter(item => item.url?.startsWith('/'));
const captures = process.argv[2];
const assets = new Map([
  ['/shared/shared-session/progress.js', 'packages/shared-session/progress.js'],
  ['/shared/shared-ui/leaderboard/index.html', 'packages/shared-ui/leaderboard/index.html'],
  ...['login', 'admin', 'art', 'monitor', 'admission'].map(page =>
    ['/' + page + '.html', 'apps/huiguan-lab/web/' + page + '.html']),
  ...['login', 'account-login', 'direct-account-login', 'admin', 'art', 'monitor', 'admission'].map(script =>
    ['/static/' + script + '.js', 'apps/huiguan-lab/web/static/' + script + '.js']),
  ['/art-orders/', 'apps/art-orders/index.html'],
  ['/art-orders/app.js', 'apps/art-orders/app.js'],
  ['/art-orders/favicon.png', 'apps/huiguan/favicon.png'],
  ['/design-system/design-system.css', 'apps/huiguan/design-system/design-system.css'],
  ...['4641f2bf79dc5e075d054686b587bd8c.png', '9858a69275873c24fa565c7a3a2a21f8.png']
    .map(file => ['/shared/shared-ui/lxh/scenes/' + file, 'packages/shared-ui/lxh/scenes/' + file]),
  ['/static/lab.css', 'apps/huiguan-lab/web/static/lab.css'],
  ['/art-orders/project.html', 'apps/art-orders/project.html'],
  ...['project.css', 'style.css', 'project.mjs'].map(file => ['/art-orders/' + file, 'apps/art-orders/' + file]),
]);
for (const file of ['lingxi.css', 'entry.css', 'tokens.css', 'lxh-ui.css', 'feedback.js', 'feedback.css', 'server-recovery.js']) {
  for (const prefix of ['/shared/shared-ui/', '/static/']) assets.set(prefix + file, 'packages/shared-ui/' + file);
}

async function run(browser, width) {
  const context = await browser.newContext({viewport: {width, height: 850}, reducedMotion: 'reduce', locale: 'zh-CN'});
  const page = await context.newPage();
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  const shot = async (name, locator) => {
    if (captures) await locator.screenshot({path: path.join(captures, name + '-' + width + '.png'), animations: 'disabled'});
  };
  const fits = async () => assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), page.url());
  const focused = async selector => assert.equal(await page.evaluate(s => {
    const el = document.activeElement;
    return el.matches(s) && el.matches(':focus-visible') && parseFloat(getComputedStyle(el).outlineWidth) >= 2;
  }, selector), true, selector);
  const hallMark = path.join(root, 'apps/huiguan/assets/ximu-white.png');
  const withMark = fs.existsSync(hallMark) && width > 760;
  let release, pending, boardRequests = 0, artRequests = 0, commits = 0;
  const blockNext = () => { pending = new Promise(resolve => { release = resolve; }); };
  async function failPending() {
    let timer;
    try {
      const timeout = new Promise((_, reject) => {
        timer = setTimeout(() => reject(new Error('No request from ' + page.url())), 6000);
      });
      await (await Promise.race([pending, timeout])).fulfill({status: 503});
    } finally { clearTimeout(timer); }
  }
  await context.route('**/*', async route => {
    const url = new URL(route.request().url());
    const p = url.pathname;
    const send = (body, contentType = 'text/javascript') => route.fulfill({body, contentType});
    if (url.host === 'api.github.com') return route.fulfill({json: [], status: ++commits === 1 ? 503 : 200});
    if (url.origin !== origin) return route.abort();
    if (p.startsWith('/app/shell/m/')) return route.fulfill({path: path.join(root, 'apps/shell/index.html')});
    if (p === '/app/portal.json') return route.fulfill({json: portal});
    if (p.startsWith('/app/modules/') || p.startsWith('/playtest/')) {
      release(route);
      return;
    }
    if (p === '/shared/shared-session/session.js') return send('export async function refreshSession(){return {logged_in:false}}');
    if (p === '/shared/shared-session/save.js') return send('export const get=()=>null, set=()=>{}');
    if (p === '/shared/shared-ui/site-nav.js') return send(
      "window.IridescentlyNav={hide(){document.documentElement.style.setProperty('--qc-nav-h','0px')},show(){}}"
    );
    if (['/shared/site-domains/index.js','/shared/shared-ui/landscape-hint.js'].includes(p)) return send('');
    if (p === '/api/progress/boards') return route.fulfill({json: {boards: [
      {board: 'level', name: '账户等级'}, {board: 'juling', name: '聚灵'}
    ]}});
    if (p === '/api/progress/me' || p === '/api/progress/chains') return route.fulfill({json: {logged_in: false, chains: []}});
    if (p === '/api/progress/leaderboard') {
      const json = {name: url.searchParams.get('board') === 'level' ? '账户等级' : '聚灵', metric: '积分', rows: []};
      if (++boardRequests === 1) release(route);
      else return route.fulfill({json});
      return;
    }
    if (p === '/api/account/direct/available') return route.fulfill({json: {issuer: origin}});
    if (p === '/api/account/available') return route.fulfill({status: 404});
    if (p === '/api/account/direct/start') return route.fulfill({status: 503});
    if (p === '/api/admission') return route.fulfill({json: {state: 'ready'}});
    if (p === '/api/monitor') return route.fulfill({status: 503});
    if (p === '/admin/api/overview' || p === '/admin/api/login') return route.fulfill({status: 401});
    if (p === '/art-orders/config.js') return send('window.GUILD_CONFIG={}');
    if (p === '/art-orders/assets/ximu-white.png') {
      return route.fulfill(withMark ? {path: hallMark} : {status: 404});
    }
    if (p === '/api/art/approved') return route.fulfill({json: {assets: []}, status: ++artRequests === 1 ? 503 : 200});
    if (assets.has(p)) return route.fulfill({path: path.join(root, assets.get(p))});
    if (!p.includes('/fonts/') && p !== '/favicon.ico') errors.push(p);
    return route.fulfill({status: 404});
  });
  try {
    for (const item of links) {
      blockNext();
      await page.goto(origin + '/app/shell/m/' + item.key);
      const busy = page.locator('.module-state.entry-state[role="status"][aria-busy="true"]');
      await busy.waitFor();
      assert.ok((await busy.textContent()).includes(item.name));
      assert.equal(await busy.evaluate(el => getComputedStyle(el, '::before').animationName), 'none');
      await fits();
      await page.keyboard.press('Tab');
      await focused('#iridescently-shell-return');
      if (item.key === 'juling') await shot('shell', page.locator('body'));
      await failPending();
      const recovery = page.locator('[role="alert"]');
      await recovery.waitFor();
      assert.ok(await recovery.getByRole('button', {name: '重新加载'}).isVisible());
    }
    blockNext();
    await page.goto(origin + '/shared/shared-ui/leaderboard/index.html');
    await page.locator('#rows .entry-state[aria-busy=true]').waitFor();
    await failPending();
    const retry = page.locator('#rows [role="alert"] .entry-action');
    await retry.waitFor();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await focused('[role=tab][aria-selected=true]');
    await page.keyboard.press('Tab');
    await focused('#rows .entry-action');
    assert.ok((await retry.boundingBox()).height >= 44);
    await fits();
    await shot('leaderboard-error', page.locator('main'));
    await page.keyboard.press('Enter');
    await page.locator('#rows .entry-state[role=status]:not([aria-busy])').waitFor();
    await focused('[role=tab][aria-selected=true]');
    await page.keyboard.press('ArrowRight');
    await page.locator('#rows .entry-state[role=status]:not([aria-busy])').waitFor();
    await focused('[data-board=juling]');
    assert.match(await page.locator('#rows').textContent(), /第一个/);
    assert.equal(boardRequests, 3);
    await shot('leaderboard-empty', page.locator('main'));

    await page.goto(origin + '/login.html');
    await page.locator('#direct-account-start').waitFor();
    await page.keyboard.press('Tab');
    await focused('#direct-account-start');
    await page.keyboard.press('Enter');
    await page.getByText(/W-503/).waitFor();
    await fits();
    await page.goto(origin + '/admission.html');
    await page.locator('#admission-enter').waitFor();
    await page.keyboard.press('Tab');
    await focused('#admission-enter');
    await fits();
    await page.goto(origin + '/monitor.html');
    await page.locator('#tiles [role=alert]').waitFor();
    await fits();
    await page.goto(origin + '/admin.html');
    await page.locator('#loginBtn').waitFor();
    await page.keyboard.press('Tab');
    await page.keyboard.press('Tab');
    await focused('#loginBtn');
    await page.keyboard.press('Enter');
    await page.getByText('密码错误').waitFor();
    await fits();
    await page.goto(origin + '/art.html');
    await page.locator('#list [role=alert] .entry-action').waitFor();
    await page.locator('#list .entry-action').press('Enter');
    await page.locator('#list .entry-state[role=status]:not([aria-busy])').waitFor();
    assert.match(await page.locator('#list').textContent(), /上传图片/);
    await fits();
    await page.goto(origin + '/art-orders/');
    await page.locator('.group-directory').waitFor();
    await page.waitForFunction(() => document.querySelector('.hall-mark').complete);
    assert.equal(await page.locator('.hall-mark').isVisible(), withMark);
    assert.match(await page.locator('.sidebar .brand').innerText(), /西木会馆/);
    assert.equal(await page.locator('#desk-new').count(), 0);
    await fits();
    await page.goto(origin + '/art-orders/project.html');
    await page.locator('#status[role=alert]').waitFor();
    await page.locator('#filters .entry-action').press('Enter');
    await page.locator('#status[role=status]:not([aria-busy])').waitFor();
    assert.match(await page.locator('#status').textContent(), /没有记录/);
    await fits();
    assert.deepEqual(errors, []);
    console.log('PASS ' + width + 'px: ' + links.length + ' shell module transitions, leaderboard, 5 LAB pages, orders and project workspace');
  } finally {
    await context.close();
  }
}

(async () => {
  const browser = await chromium.launch({executablePath: process.env.CHROMIUM_EXECUTABLE || undefined});
  try {
    for (const width of [1440, 390]) await run(browser, width);
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
