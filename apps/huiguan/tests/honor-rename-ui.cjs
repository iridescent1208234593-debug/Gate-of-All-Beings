/* 玩家端妖王改名入口：真实浏览器里点击、提交、审核中状态。 */
'use strict';
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {chromium} = require('playwright');

function section(html, start, end) {
  const first = html.indexOf(start);
  const last = html.indexOf(end, first + start.length);
  assert(first >= 0 && last > first, 'missing fixture section: ' + start);
  return html.slice(first, last);
}

async function main() {
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'index.html'), 'utf8');
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.setContent('<div id="roleLine"></div><button class="limit-apply">apply</button>');
    await page.addScriptTag({content: [
      section(html, 'function escapeHtml(', '// 配色颜色'),
      section(html, 'function renderRoleLine(', 'function ensureElderChooser('),
      section(html, 'async function openHonorRename(', 'async function applyElder('),
      `window.toasts = [];
       window.calls = [];
       window.answers = [];
       function showToast(kind, message, ms) { window.toasts.push([kind, message, ms]); }
       window.IridescentlyFeedback = {
         prompt: async () => window.answers.length ? window.answers.shift() : null,
       };
       window.fetch = async (url, options) => {
         window.calls.push({url, options});
         return {ok: true, json: async () => ({ok: true, status: 'pending'})};
       };
       var currentUser = {
         logged_in: true, role: 'user', honor_kind: 'yaowang',
         honor_alias: '旧王', honor_pending: false, honor_pending_type: '',
       };
       window.currentUser = currentUser;`,
    ].join('\n')});

    await page.evaluate(() => renderRoleLine());
    assert.equal(await page.locator('#roleLine button').textContent(), '申请改名');
    assert.equal(await page.locator('#roleLine button').getAttribute('onclick'), 'openHonorRename()');

    // 取消第一个弹窗：不应发请求，按钮还在。
    await page.evaluate(() => { window.answers = [null]; });
    await page.locator('#roleLine button').click();
    await page.waitForTimeout(50);
    assert.deepEqual(await page.evaluate(() => window.calls), []);
    assert.equal(await page.locator('#roleLine button').count(), 1);

    // 正常提交：把别称和理由送到接口，随后进入“改名审核中”。
    await page.evaluate(() => { window.answers = ['新王', '这是改名理由']; });
    await page.locator('#roleLine button').click();
    await page.waitForFunction(() => window.calls.length === 1);
    const call = await page.evaluate(() => window.calls[0]);
    assert.equal(call.url, '/api/honor/rename');
    assert.equal(call.options.method, 'POST');
    assert.equal(call.options.headers['Content-Type'], 'application/json');
    assert.deepEqual(JSON.parse(call.options.body), {alias: '新王', reason: '这是改名理由'});

    const state = await page.evaluate(() => ({
      pending: currentUser.honor_pending,
      type: currentUser.honor_pending_type,
      text: document.getElementById('roleLine').textContent,
      buttons: document.querySelectorAll('#roleLine button').length,
      toast: window.toasts[0],
    }));
    assert.equal(state.pending, true);
    assert.equal(state.type, 'rename');
    assert.match(state.text, /改名审核中/);
    assert.equal(state.buttons, 0);
    assert.match(state.toast[1], /改名申请已提交/);

    // 后端若返回失败，不能把前端状态误改成审核中。
    await page.evaluate(() => {
      currentUser.honor_pending = false;
      currentUser.honor_pending_type = '';
      window.calls = [];
      window.toasts = [];
      window.answers = ['另一个王', '另一个理由'];
      window.fetch = async (url, options) => {
        window.calls.push({url, options});
        return {ok: true, json: async () => ({ok: false, error: '你已有一份待审核的头衔申请'})};
      };
      renderRoleLine();
    });
    await page.locator('#roleLine button').click();
    await page.waitForFunction(() => window.calls.length === 1);
    const failed = await page.evaluate(() => ({
      pending: currentUser.honor_pending,
      text: document.getElementById('roleLine').textContent,
      toast: window.toasts[0],
    }));
    assert.equal(failed.pending, false);
    assert.match(failed.text, /申请改名/);
    assert.match(failed.toast[1], /你已有一份待审核的头衔申请/);

    console.log('PASS 玩家端改名：取消、提交、审核中、失败回退');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
