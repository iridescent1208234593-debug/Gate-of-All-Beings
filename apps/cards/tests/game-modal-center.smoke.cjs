const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '../../..');
const distDir = path.join(root, 'apps/cards/dist');
assert(fs.existsSync(path.join(distDir, 'index.html')), 'Build apps/cards first: npm run build --prefix apps/cards');

const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.webp': 'image/webp',
  '.jpg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.webmanifest': 'application/manifest+json',
};

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://127.0.0.1');
  const p = decodeURIComponent(url.pathname);
  const send = (body, type, status = 200) => {
    res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (p === '/shared/site-domains/index.js') {
    return send("window.IridescentlyDomains={service:()=>'zszm',url:(_,x='')=>location.origin+x};", types['.js']);
  }
  if (p.startsWith('/design-system/')) {
    const f = path.join(root, 'apps/huiguan/design-system', p.slice('/design-system/'.length));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return send(fs.readFileSync(f), types[path.extname(f)] || 'text/plain');
  }
  if (['/avatar-cropper.js', '/avatar-cropper.css'].includes(p)) {
    const f = path.join(root, 'apps/huiguan', p.slice(1));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return send(fs.readFileSync(f), types[path.extname(f)] || 'text/plain');
  }
  if (['/assets/site-language.js', '/assets/iridescently-mark.png'].includes(p)) {
    const f = path.join(root, 'apps/www', p.slice(1));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) return send(fs.readFileSync(f), types[path.extname(f)] || 'text/plain');
  }
  if (p.startsWith('/shared/')) {
    const f = path.join(root, 'packages', p.slice('/shared/'.length));
    if (fs.existsSync(f) && fs.statSync(f).isFile()) {
      return send(fs.readFileSync(f), types[path.extname(f)] || 'application/octet-stream');
    }
    return send('', 'text/plain', 200);
  }
  const rel = p === '/' ? 'index.html' : p.replace(/^\/+/, '');
  const file = path.resolve(distDir, rel);
  if (file.startsWith(distDir) && fs.existsSync(file) && fs.statSync(file).isFile()) {
    return send(fs.readFileSync(file), types[path.extname(file)] || 'application/octet-stream');
  }
  return send(fs.readFileSync(path.join(distDir, 'index.html')), types['.html']);
});

async function assertDialogCentered(page, vp, label) {
  const rect = await page.evaluate(() => {
    const dlg = document.querySelector('dialog.game-modal[open]');
    if (!dlg) return null;
    const r = dlg.getBoundingClientRect();
    return { left: r.left, top: r.top, width: r.width, height: r.height };
  });
  assert(rect, `${label} (${vp.width}x${vp.height}): expected open dialog.game-modal`);
  assert(rect.left > 0 && rect.top > 0, `${label} (${vp.width}x${vp.height}): dialog pinned to edge (left=${rect.left}, top=${rect.top})`);
  const cx = rect.left + rect.width / 2;
  const cy = rect.top + rect.height / 2;
  assert(Math.abs(cx - vp.width / 2) <= 2, `${label} (${vp.width}x${vp.height}): horizontal center ${cx} != ${vp.width / 2}`);
  assert(Math.abs(cy - vp.height / 2) <= 2, `${label} (${vp.width}x${vp.height}): vertical center ${cy} != ${vp.height / 2}`);
}

(async () => {
  let browser;
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const launchOpts = { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] };
    if (process.env.CHROMIUM_EXECUTABLE) launchOpts.executablePath = process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch(launchOpts);

    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const ctx = await browser.newContext({ viewport: vp, serviceWorkers: 'block', locale: 'zh-CN' });
      await ctx.addInitScript((origin) => {
        if (location.origin === origin) sessionStorage.setItem('zszm.enteredThisTab', '1');
      }, base);
      await ctx.route('**/*', (route) => {
        const req = route.request();
        const url = new URL(req.url());
        if (url.origin !== base) return route.abort();
        if (['/api/user', '/api/sso-user'].includes(url.pathname)) {
          return route.fulfill({ json: { logged_in: true, user_id: 'test-cards', kind: 'local', nickname: '测试旅人' } });
        }
        if (url.pathname === '/api/card-balance') {
          return route.fulfill({ json: { revision: 0, updatedAt: null, overrides: {}, editable: true } });
        }
        if (url.pathname === '/api/gate/identity') {
          const identity = { schema_version: 1, id: 'main', display_name: '测试旅人', species_name: '测试灵体', avatar_frame_id: 'default' };
          return route.fulfill({ json: { logged_in: true, owner: { kind: 'local', user_id: 'test-cards' }, identity, identities: [identity] } });
        }
        if (url.pathname.startsWith('/api/')) return route.fulfill({ json: { ok: true } });
        return route.continue();
      });

      const page = await ctx.newPage();
      page.setDefaultTimeout(15000);
      page.on('pageerror', (e) => console.error('PAGEERROR:', e.message));
      await page.goto(base + '/#collection', { waitUntil: 'domcontentloaded' });
      const navCollection = page.locator('.game-header nav button', { hasText: '灵卡图鉴' });
      if (await navCollection.isVisible().catch(() => false)) {
        await navCollection.click();
      }
      await page.locator('.collection-grid .collection-entry button, .collection-grid .spirit-card').first().click();
      await page.locator('dialog.game-modal.card-editor[open]').waitFor();
      await assertDialogCentered(page, vp, 'CardEditor');
      await page.locator('dialog.game-modal.card-editor button[aria-label="关闭数值管理"]').click();
      await page.locator('dialog.game-modal.card-editor[open]').waitFor({ state: 'detached' });

      const helpBtn = page.locator('button[aria-label="玩法说明"]');
      if (await helpBtn.isVisible()) {
        await helpBtn.click();
        await page.locator('dialog.game-modal[open]').waitFor();
        await assertDialogCentered(page, vp, 'HelpModal');
      }
      await ctx.close();
    }

    console.log('PASS game-modal-center (1440x900 & 390x844: CardEditor + HelpModal centered)');
  } finally {
    await browser?.close();
    server.close();
  }
})();
