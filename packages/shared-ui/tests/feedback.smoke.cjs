const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const root = path.resolve(__dirname, '../../..');
// Scan actual entry code, including inline scripts. PWA install events, LXHUI
// methods and the local character selection handlers are not browser dialogs.
function checkEntries(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!entry.name.startsWith('.') && !['dist', 'build', 'node_modules', 'tests', 'third_party'].includes(entry.name)) {
        checkEntries(file);
      }
      continue;
    }
    if (!entry.isFile() || !/\.(html|[cm]?js|jsx|ts|tsx)$/.test(entry.name)) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const match of src.matchAll(/(?<![\w$.])(?:(window|globalThis|self)\s*\.\s*)?(alert|confirm|prompt)\s*\(/g)) {
      if (!match[1] && match[2] === 'confirm' && /function\s+confirm\s*\(/.test(src)) continue;
      assert.fail(path.relative(root, file) + ': native dialog call ' + match[0]);
    }
    for (const match of src.matchAll(/\bIridescentlyFeedback\??\.(\w+)\s*\(/g)) {
      assert(['confirmDialog', 'promptDialog', 'copyText', 'toast'].includes(match[1]),
        path.relative(root, file) + ': unknown feedback method ' + match[1]);
    }
    if (entry.name.endsWith('.html') && /IridescentlyFeedback|(?:creator-profile|creator-admin|homepage-content|fan-history|coc|static\/art|static\/admin)\.js/.test(src)) {
      assert.match(src, /<script [^>]*src="[^"]*\/feedback\.js/, file + ' needs feedback.js');
      assert.match(src, /<link [^>]*href="[^"]*\/feedback\.css/, file + ' needs feedback.css');
    }
  }
}
checkEntries(path.join(root, 'apps'));
checkEntries(path.join(root, 'packages'));

const html = `<!DOCTYPE html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<link rel="stylesheet" href="/feedback.css">
</head>
<body>
<button id="btnToast" type="button">toast</button>
<button id="btnConfirm" type="button">confirm</button>
<button id="btnPrompt" type="button">prompt</button>
<script src="/feedback.js"></script>
</body>
</html>`;

const server = http.createServer((req, res) => {
  const url = req.url.split('?')[0];
  const lab = {
    '/art': 'art.html',
    '/static/lab.css': 'static/lab.css',
    '/static/art.js': 'static/art.js',
    '/lab-bridge.js': 'play/lab-bridge.js',
  };
  if (url === '/api/art/approved') return res.end('{"assets":[]}');
  if (Object.hasOwn(lab, url)) {
    const type = url === '/art' ? 'text/html' : url.endsWith('.css') ? 'text/css' : 'text/javascript';
    res.writeHead(200, { 'Content-Type': type + '; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(root, 'apps/huiguan-lab/web', lab[url])));
  }
  if (url === '/') {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    return res.end(html);
  }
  const asset = url.replace(/^\/static\//, '/');
  if (['/feedback.css', '/entry.css', '/tokens.css', '/lingxi.css'].includes(asset)) {
    res.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(root, 'packages/shared-ui', asset)));
  }
  if (asset === '/feedback.js') {
    res.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' });
    return res.end(fs.readFileSync(path.join(root, 'packages/shared-ui/feedback.js')));
  }
  res.writeHead(404).end();
});

(async () => {
  let browser;
  await new Promise((resolve, reject) => server.listen(0, '127.0.0.1', resolve).once('error', reject));
  const base = 'http://127.0.0.1:' + server.address().port;
  try {
    const launchOpts = { args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader'] };
    if (process.env.CHROMIUM_EXECUTABLE) launchOpts.executablePath = process.env.CHROMIUM_EXECUTABLE;
    browser = await chromium.launch(launchOpts);

    for (const vp of [{ width: 1440, height: 900 }, { width: 390, height: 844 }]) {
      const context = await browser.newContext({ viewport: vp, locale: 'zh-CN' });
      const page = await context.newPage();
      page.setDefaultTimeout(5000);
      const errors = [];
      page.on('response', response => {
        if (response.status() >= 400 && /\.(?:css|js)(?:\?|$)/.test(response.url())) errors.push(response.url());
      });
      page.on('dialog', async dialog => { errors.push('native ' + dialog.type()); await dialog.dismiss(); });
      page.on('pageerror', (e) => errors.push(e.message));
      await page.goto(base + '/');
      assert.equal(await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--page-tap').trim()), '44px');

      // 1. Toast XSS safety, roles, error close button & duration:0 persistence
      await page.evaluate(() => {
        window.__xss = false;
        window.IridescentlyFeedback.toast('<img src=x onerror="window.__xss=true">', { tone: 'error', duration: 200 });
        window.IridescentlyFeedback.toast('已保存', { tone: 'success', duration: 200 });
        window.IridescentlyFeedback.toast('常驻提示', { tone: 'info', duration: 0 });
      });
      assert.equal(await page.evaluate(() => window.__xss), false);
      assert.equal(await page.locator('.qc-toast--error[role="alert"]').count(), 1);
      assert.equal(await page.locator('.qc-toast--error .qc-toast__close').count(), 1);
      assert.equal(await page.locator('.qc-toast--success[role="status"]').count(), 1);
      await page.waitForTimeout(300);
      // Only the duration:0 persistent toast remains until manually closed
      assert.equal(await page.locator('.qc-toast').count(), 1);
      await page.locator('.qc-toast .qc-toast__close').click();
      assert.equal(await page.locator('.qc-toast').count(), 0);

      // 2. Confirm dialog: ARIA, Escape -> false + focus restore, padding click does NOT close, >= 44px buttons
      await page.locator('#btnConfirm').focus();
      const cancelPromise = page.evaluate(() => window.IridescentlyFeedback.confirmDialog({
        title: '删除确认',
        message: '确定删除？',
        confirmText: '删除',
        danger: true,
      }));
      const dlg = page.locator('dialog.qc-dialog[open]');
      await dlg.waitFor();
      assert.equal(await dlg.locator('input').isVisible(), false, 'hidden input leaked into confirmation');
      assert.equal(await dlg.locator('[data-role="cancel"]').evaluate(el => el === document.activeElement), true);
      assert.equal(await dlg.getAttribute('aria-labelledby'), 'qc-dialog-title');
      assert.equal(await dlg.getAttribute('aria-describedby'), 'qc-dialog-body');
      // Click inside dialog padding (top-left + 4px) must NOT dismiss the dialog
      const box = await dlg.boundingBox();
      await page.mouse.click(box.x + 4, box.y + 4);
      assert.equal(await dlg.count(), 1);
      const btnHeights = await page.evaluate(() =>
        [...document.querySelectorAll('.qc-dialog__btn')].map((el) => el.getBoundingClientRect().height)
      );
      assert(btnHeights.every((h) => h >= 44), `Dialog buttons must be >=44px, got ${btnHeights}`);
      await page.keyboard.press('Escape');
      assert.equal(await cancelPromise, false);
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'btnConfirm');

      // 3. Zero-delay back-to-back confirmDialog -> promptDialog chain (regression test for close race)
      const chainPromise = page.evaluate(async () => {
        const ok = await window.IridescentlyFeedback.confirmDialog('第一步确认');
        if (!ok) return { ok, val: 'aborted' };
        const val = await window.IridescentlyFeedback.promptDialog({
          title: '第二步输入',
          message: '请输入内容',
          defaultValue: 'chain-ok',
        });
        return { ok, val };
      });
      await dlg.waitFor();
      await page.locator('dialog.qc-dialog [data-role="confirm"]').click();
      await page.locator('dialog.qc-dialog[open] input.qc-dialog__input').waitFor();
      assert.equal(await page.locator('label.qc-dialog__label[for="qc-dialog-input"]').count(), 1);
      await page.locator('dialog.qc-dialog [data-role="confirm"]').click();
      assert.deepEqual(await chainPromise, { ok: true, val: 'chain-ok' });

      // 4. Prompt dialog: Escape -> null, Submit -> value, DOM input cleared on close
      const promptCancel = page.evaluate(() => window.IridescentlyFeedback.promptDialog({
        title: '输入',
        message: '请输入',
        defaultValue: 'secret-val',
      }));
      await dlg.waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await promptCancel, null);
      assert.equal(await page.locator('dialog.qc-dialog input.qc-dialog__input').inputValue(), '');

      const promptOk = page.evaluate(() => window.IridescentlyFeedback.promptDialog({
        title: '输入',
        message: '请输入',
        defaultValue: '6',
      }));
      await dlg.waitFor();
      await page.locator('dialog.qc-dialog input.qc-dialog__input').fill('12');
      await page.locator('dialog.qc-dialog [data-role="confirm"]').click();
      assert.equal(await promptOk, '12');
      assert.equal(await page.locator('dialog.qc-dialog input.qc-dialog__input').inputValue(), '');
      // Enter generates a click with coordinates (0, 0); this is not a backdrop press.
      const keyboard = page.evaluate(() => IridescentlyFeedback.promptDialog({ defaultValue: '键盘确认' }));
      await dlg.waitFor();
      await page.keyboard.press('Enter');
      assert.equal(await keyboard, '键盘确认');
      const overlap = page.evaluate(() => Promise.all([
        IridescentlyFeedback.promptDialog('先输入'),
        IridescentlyFeedback.confirmDialog('再确认'),
      ]));
      await dlg.waitFor();
      await page.keyboard.press('Enter');
      assert.deepEqual(await overlap, [null, true]);
      const backdrop = page.evaluate(() => IridescentlyFeedback.confirmDialog('点击遮罩'));
      await dlg.waitFor();
      await page.mouse.click(1, 1);
      assert.equal(await backdrop, false);

      // Clipboard denial keeps multiline snippets selectable without a native prompt.
      const manual = page.evaluate(() => {
        Object.defineProperty(navigator, 'clipboard', { value: undefined });
        return IridescentlyFeedback.copyText('一行\n二行');
      });
      await dlg.waitFor();
      assert.equal(await dlg.locator('textarea').inputValue(), '一行\n二行');
      assert.equal(await dlg.locator('textarea').evaluate(el => el.readOnly && el.selectionEnd === el.value.length), true);
      await page.keyboard.press('Escape');
      assert.equal(await manual, false);

      // Work orders keep their task dialog open under two consecutive progress prompts.
      const orders = fs.readFileSync(path.join(root, 'apps/art-orders/app.js'), 'utf8');
      await page.addScriptTag({ content: orders.slice(0, orders.indexOf('function renderInbox()')) });
      const progress = page.evaluate(async () => {
        const task = document.createElement('dialog');
        document.body.appendChild(task);
        task.showModal();
        const note = await promptDialog({ title: '进度说明' });
        const percent = await promptDialog({ title: '进度' });
        return { note, percent, taskOpen: task.open };
      });
      const field = page.locator('dialog.order-feedback-dialog[open] input');
      await field.fill('初稿');
      await field.press('Enter');
      await field.fill('30');
      await field.press('Enter');
      assert.deepEqual(await progress, { note: '初稿', percent: '30', taskOpen: true });

      // LAB: load the real page, draw a pixel and only clear it after confirmation.
      await page.goto(base + '/art');
      await page.locator('#drawing').evaluate(el => el.getContext('2d').fillRect(0, 0, 1, 1));
      const alpha = () => page.locator('#drawing').evaluate(el => el.getContext('2d').getImageData(0, 0, 1, 1).data[3]);
      await page.locator('#clearDrawing').click();
      await dlg.waitFor();
      await page.keyboard.press('Escape');
      assert.equal(await alpha(), 255);
      await page.locator('#clearDrawing').click();
      await dlg.locator('[data-role="confirm"]').click();
      assert.equal(await alpha(), 0);
      await page.addScriptTag({ url: '/lab-bridge.js' });
      const nickname = page.evaluate(() => new Promise(resolve => zszmLab.promptText('昵称', '原名', resolve)));
      await dlg.locator('input').fill('新名字');
      await page.keyboard.press('Enter');
      assert.equal(await nickname, '新名字');

      assert.equal(errors.length, 0, `Unexpected page errors: ${errors.join('; ')}`);
      await context.close();
    }

    console.log('PASS shared-ui feedback smoke (1440x900 & 390x844 + LAB + app and package source scan)');
  } finally {
    await browser?.close();
    server.close();
  }
})();
