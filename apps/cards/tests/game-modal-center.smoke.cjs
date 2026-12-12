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
      const editable = vp.width === 390;
      const writes = [];
      let snapshot = { revision: 17, updatedAt: null, overrides: {
        claw: { cost: 1, effect: { damage: 11 }, exhaust: false, target: 'single', condition: 'none' },
      }, editable, ...(editable ? { token: 'local-test-token' } : {}) };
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
          return route.fulfill({ json: snapshot });
        }
        if (url.pathname.startsWith('/api/card-balance/cards/')) {
          const body = req.postDataJSON();
          writes.push({ path: url.pathname, method: req.method(), token: req.headers()['x-card-admin-token'], body });
          snapshot = { ...snapshot, revision: snapshot.revision + 1, overrides: body.value ? { claw: body.value } : {} };
          return route.fulfill({ json: snapshot });
        }
        if (url.pathname.startsWith('/art-orders/')) {
          const file = url.pathname.slice('/art-orders/'.length) || 'index.html';
          if (!['index.html','config.js','app.js','style.css'].includes(file)) return route.abort();
          return route.fulfill({ path: path.join(root, 'apps/art-orders', file) });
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
      const openClaw = () => page.locator('.collection-grid .spirit-card', { hasText: '利爪' }).first().click();
      await page.getByText('数值配置已连接 · 版本 17', { exact: false }).waitFor({ state: 'attached' });
      await openClaw();
      const editor = page.locator('dialog.game-modal.card-editor[open]');
      await editor.waitFor();
      await assertDialogCentered(page, vp, 'CardEditor');
      const damage = editor.getByRole('spinbutton', { name: '伤害', exact: true });
      assert.equal(await damage.inputValue(), '11');
      if (editable) {
        assert.equal(await editor.getByRole('button', { name: '生成工单草案' }).count(), 0);
        await damage.fill('13');
        await editor.getByRole('button', { name: '保存数值' }).click();
        await editor.waitFor({ state: 'detached' });
        assert.equal(writes[0].body.value.effect.damage, 13);
        await openClaw();
        await editor.getByRole('button', { name: '恢复默认并保存' }).click();
        await editor.waitFor({ state: 'detached' });
        assert.deepEqual(writes.map(({ path, method, token, body }) => [path, method, token, body.revision]), [
          ['/api/card-balance/cards/claw', 'PUT', 'local-test-token', 17],
          ['/api/card-balance/cards/claw', 'PUT', 'local-test-token', 18],
        ]);
        assert.equal(writes[1].body.value, null);
      } else {
        const generate = editor.getByRole('button', { name: '生成工单草案' });
        assert.equal(await generate.isDisabled(), true);
        assert.equal(await editor.getByRole('button', { name: '保存数值' }).count(), 0);
        assert.equal(await editor.getByRole('button', { name: '恢复默认并保存' }).count(), 0);
        await damage.fill('1000');
        assert.equal(await generate.isDisabled(), true);
        await damage.fill('13');
        await editor.getByLabel('效果预览').getByText('伤害 13。').waitFor();
        await editor.locator('form').dispatchEvent('submit');
        await generate.click();
        const link = editor.getByRole('link', { name: '在工单页面打开草案' });
        const popup = page.waitForEvent('popup');
        await link.click();
        const draftPage = await popup;
        await draftPage.locator('#list').getByText(/灵卡调参建议.*利爪/).waitFor();
        assert.match(await draftPage.locator('#list').innerText(), /伤害：11 → 13/);
        const destination = new URL(draftPage.url());
        assert.equal(destination.origin, base);
        assert.equal(destination.pathname, '/art-orders/');
        const draft = new URLSearchParams(destination.hash.slice(1));
        assert.equal(draft.get('title'), '灵卡调参建议 · 利爪（claw）');
        assert.match(draft.get('acceptance'), /当前数值配置修订：17[\s\S]+伤害：11 → 13[\s\S]+验收标准/);
        await draftPage.close();
        await damage.fill('11');
        assert.equal(await generate.isDisabled(), true);
        assert.equal(await link.count(), 0);
        assert.equal(writes.length, 0);
        await editor.getByRole('button', { name: '关闭数值管理' }).click();
        await editor.waitFor({ state: 'detached' });
      }

      const helpBtn = page.locator('button[aria-label="玩法说明"]');
      if (await helpBtn.isVisible()) {
        await helpBtn.click();
        await page.locator('dialog.game-modal[open]').waitFor();
        await assertDialogCentered(page, vp, 'HelpModal');
      }
      await ctx.close();
    }

    console.log('PASS game-modal-center (modal layout, remote proposal handoff, local save and reset)');
  } finally {
    await browser?.close();
    server.close();
  }
})();
