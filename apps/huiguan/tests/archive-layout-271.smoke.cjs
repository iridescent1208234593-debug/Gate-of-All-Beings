const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '../../..');
const huiguanDir = path.join(root, 'apps/huiguan');
const indexHtml = fs.readFileSync(path.join(huiguanDir, 'index.html'), 'utf8');
assert.doesNotMatch(indexHtml, /archive-(?:layout|frames)\.css|class="archive-home"/,
  'the archive must use the original homepage layout');

let officialMode = 'ok'; // 'ok' | 'empty' | 'error'
const sampleChars = [
  { id: 1, name: '罗小黑', category: '妖精', image: '/favicon.png' },
  { id: 2, name: '无限', category: '人类', image: '/favicon.png' },
  { id: 3, name: '风息', category: '妖精', image: '/favicon.png' },
];

const types = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.png': 'image/png',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = url.pathname;
  const send = (body, type, status = 200) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  };

  if (p === '/' || p === '/index.html') return send(indexHtml, types['.html']);
  if (p === '/api/official/characters') {
    if (officialMode === 'error') return send(JSON.stringify({ error: 'mock error' }), types['.json'], 500);
    if (officialMode === 'empty') return send(JSON.stringify({ characters: [], total: 0 }), types['.json']);
    return send(JSON.stringify({ characters: sampleChars, total: sampleChars.length }), types['.json']);
  }
  if (p === '/api/fan/list') return send(JSON.stringify({ characters: sampleChars }), types['.json']);
  if (p === '/api/fanart' || p === '/api/fan/characters') return send(JSON.stringify({ items: [], characters: [] }), types['.json']);
  if (p === '/api/user' || p === '/api/sso-user') return send(JSON.stringify({ logged_in: false }), types['.json']);
  if (p.startsWith('/api/')) return send(JSON.stringify({ ok: true }), types['.json']);

  if (p === '/shared/site-domains/index.js') {
    return send("window.IridescentlyDomains={service:()=>'huiguan',url:(_,x='')=>location.origin+x};", types['.js']);
  }
  if (p.startsWith('/shared/') || p.startsWith('/design-system/ui/')) {
    const f = p.startsWith('/shared/') ? path.join(root, 'packages', p.slice('/shared/'.length))
      : path.join(root, 'packages/shared-ui', p.slice('/design-system/ui/'.length));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return send(fs.readFileSync(f), types[path.extname(f)] || 'text/plain');
    return send('', 'text/plain', 200);
  }
  const local = path.join(huiguanDir, p.slice(1));
  if (fs.existsSync(local) && fs.statSync(local).isFile()) {
    return send(fs.readFileSync(local), types[path.extname(local)] || 'application/octet-stream');
  }
  return send('', 'text/plain', 404);
});

const door = (page, key) => page.locator('.archive-door[data-door="' + key + '"] .door-main');

async function settleGrid(page) {
  await page.waitForFunction(() => document.querySelector('.archive-door-grid').getAnimations().length === 0);
}

async function checkIdle(page, mobile) {
  const grid = page.locator('.archive-door-grid');
  await grid.locator('.archive-door:not([inert]) .door-main[aria-expanded="false"]').first().waitFor();
  await settleGrid(page);
  assert.equal(await grid.getAttribute('data-selected'), null);
  const mark = page.locator('.archive-room-mark');
  await mark.evaluate(img => img.decode());
  const logo = await mark.boundingBox();
  const title = await page.locator('.archive-room-heading h2').boundingBox();
  assert(logo.width > 0 && logo.width === logo.height && logo.x + logo.width <= title.x,
    'the complete square hall mark sits beside the archive title');
  assert.equal(await grid.locator('.door-sub').count(), 0, 'the extra floating tab must stay removed');
  const columns = await grid.locator('.archive-door').evaluateAll(nodes => nodes.map(node => {
    const { top, bottom, width } = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      top, bottom, width,
      tint: style.backgroundImage,
      topRule: parseFloat(style.borderTopWidth),
      edges: [style.borderLeftWidth, style.borderRightWidth, style.borderBottomWidth, style.borderRadius],
    };
  }));
  assert.equal(columns.length, 3);
  for (const col of columns) {
    assert(col.topRule > 0 && col.edges.every(value => parseFloat(value) === 0), 'only a top rule, no rounded frame');
    assert(col.tint.includes('linear-gradient'), 'each page keeps its gradient');
    assert(col.width > 0 && Math.abs(col.width - columns[0].width) < 2, 'three equally wide pages');
  }
  assert.equal(new Set(columns.map(c => c.tint)).size, 3);
  if (mobile) {
    assert(columns[1].top >= columns[0].bottom && columns[2].top >= columns[1].bottom, 'stack on mobile');
  } else {
    assert(columns.every(c => Math.abs(c.top - columns[0].top) < 2), 'one row on desktop');
  }
  for (const id of ['#homeOfficialGrid', '#homeFanGrid']) {
    const thumbnails = page.locator(id + ' .home-character');
    await thumbnails.nth(2).waitFor();
    const [first, second, third] = await thumbnails.evaluateAll(nodes => nodes.map(n => n.getBoundingClientRect().top));
    assert(Math.abs(second - first) < 2 && third > second, id + ' must show two thumbnails per row');
  }
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal scroll');
}

async function checkSelected(page, key, mobile) {
  await page.locator('.archive-door-grid[data-selected="' + key + '"]').waitFor();
  await settleGrid(page);
  assert.equal(await door(page, key).getAttribute('aria-expanded'), 'true');
  // Measure all three pages in one frame, even during the scrolling transition.
  const pages = await page.locator('.archive-door').evaluateAll(nodes => nodes.map(node => {
    const main = node.querySelector('.door-main');
    const { width, height, bottom, x, y } = node.getBoundingClientRect();
    const style = getComputedStyle(node);
    return {
      key: node.dataset.door, width, height, bottom, x, y,
      writing: getComputedStyle(main).writingMode,
      visible: main.checkVisibility({ opacityProperty: true, visibilityProperty: true }) && !main.disabled && !main.closest('[inert]'),
      bodyHidden: node.querySelector('.archive-body').inert,
      position: style.position,
    };
  }));
  const active = pages.find(p => p.key === key);
  const edges = pages.filter(p => p.key !== key);
  assert.equal(edges.length, 2);
  for (const edge of edges) {
    assert(edge.visible && edge.bodyHidden, 'only the other pages’ contents collapse, their buttons stay available');
    if (mobile) {
      assert.equal(edge.writing, 'horizontal-tb');
      assert(edge.height >= 44 && edge.height < 110 && edge.bottom <= active.y + 1, 'compact controls above the open page');
    } else {
      assert.equal(edge.writing, 'vertical-rl');
      assert.equal(edge.position, 'sticky');
      assert(edge.width >= 43 && edge.width < active.width / 4, 'narrow desktop spines');
      assert(edge.x + edge.width <= active.x + 1 || edge.x >= active.x + active.width - 1, 'spines stay to the side');
    }
  }
  if (mobile) assert(Math.abs(edges[0].y - edges[1].y) < 2 && edges[0].x !== edges[1].x, 'same row above');
  assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), 'no horizontal scroll');
  if (key === 'official') assert(await page.locator('.archive-links a[href="/works.html"]').isVisible(), 'fan art link in the official archive');
}

async function exerciseArchive(browser, base, mobile) {
  const viewport = mobile ? { width: 390, height: 844 } : { width: 1440, height: 900 };
  const ctx = await browser.newContext({ viewport, hasTouch: mobile, locale: 'zh-CN' });
  await ctx.route('**/*', route => new URL(route.request().url()).origin === base ? route.continue() : route.abort());
  // A returning visitor has seen the intro and the tour that scrolls back to the hero.
  await ctx.addInitScript(() => {
    sessionStorage.setItem('huiguan.model-intro.v2', '1');
    const skipped = { status: 'skipped', seen: [] };
    localStorage.setItem('iridescently.onboarding.v1', JSON.stringify({ v: 1, chapters: { world: skipped, identity: skipped } }));
  });
  const page = await ctx.newPage();
  page.setDefaultTimeout(12000);
  const room = page.locator('#archiveRoom');
  const roomTop = () => room.evaluate(n => n.getBoundingClientRect().top + scrollY);
  await page.goto(base, { waitUntil: 'domcontentloaded' });
  const before = await roomTop();
  await page.locator('#archiveRoom[aria-hidden="false"]:not([inert])').waitFor();
  await room.evaluate(n => window.scrollTo({ top: n.getBoundingClientRect().top + scrollY - 76, behavior: 'instant' }));
  assert(Math.abs(await roomTop() - before) < 2, 'revealing the archive must not collapse the hero or jump scroll');
  await checkIdle(page, mobile);

  if (!mobile) {
    await door(page, 'character').hover();
    await page.locator('.archive-door-grid[data-focus="character"]').waitFor();
    await settleGrid(page);
    const [left, middle] = await page.locator('.archive-door').evaluateAll(nodes =>
      nodes.map(n => ({ width: n.getBoundingClientRect().width, opacity: Number(getComputedStyle(n).opacity) })));
    assert(middle.width > left.width * 1.5 && left.opacity < 0.6, 'hover expands the page and dims its neighbours ' + JSON.stringify({ left, middle }));
    await door(page, 'character').click();
    await page.waitForFunction(start => {
      const width = document.querySelector('[data-door="official"]').getBoundingClientRect().width;
      return width > 55 && width < start * 0.95;
    }, left.width, { timeout: 2500 });
  } else {
    await door(page, 'character').tap();
  }
  await checkSelected(page, 'character', mobile);
  assert(Math.abs(await roomTop() - before) < 2, 'opening a page must leave the archive anchor in place');

  // Switch directly via the two remaining spines, without resetting first.
  for (const key of ['fan', 'official', 'character']) {
    const button = door(page, key);
    if (mobile) await button.tap();
    else await button.click();
    await checkSelected(page, key, mobile);
  }
  const reset = page.locator('#archiveReset');
  if (mobile) await reset.tap();
  else await reset.click();
  if (!mobile) await page.mouse.move(0, 0);
  await checkIdle(page, mobile);
  assert(await reset.isHidden(), 'the return control must hide after reset');

  if (!mobile) {
    for (const mode of ['empty', 'error']) {
      officialMode = mode;
      await page.locator('#homeOfficialSearch').fill(mode);
      const note = page.locator('#homeOfficialGrid > .archive-note').filter({ hasText: mode === 'empty' ? '没有匹配' : '暂时无法加载' });
      await note.waitFor();
      assert(await note.evaluate(n => n.offsetWidth >= n.parentElement.clientWidth * 0.9), mode + ' spans both columns');
    }
    officialMode = 'ok';
  }
  await ctx.close();
}

(async () => {
  let browser;
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const launchOpts = { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] };
    if (process.env.CHROMIUM_EXECUTABLE) launchOpts.executablePath = process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch(launchOpts);
    await exerciseArchive(browser, base, false);
    await exerciseArchive(browser, base, true);
    console.log('PASS archive-layout #271 (real homepage, three pages, desktop side spines, mobile top controls, return, search empty/error)');
  } finally {
    await browser?.close();
    server.close();
  }
})();
