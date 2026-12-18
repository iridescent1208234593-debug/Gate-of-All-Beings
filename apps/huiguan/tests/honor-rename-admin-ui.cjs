/* 馆长端改名申请：旧/新别称、理由、按钮类型和审核动作。 */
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
  const html = fs.readFileSync(path.resolve(__dirname, '..', 'admin.html'), 'utf8');
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_EXECUTABLE || undefined,
  });
  try {
    const page = await browser.newPage();
    page.setDefaultTimeout(5000);
    await page.setContent('<div id="honorBox"></div><div id="err"></div><button class="limit-apply">x</button>');
    await page.addScriptTag({content: [
      section(html, 'function escapeHtml(', 'let selfInfo'),
      section(html, 'async function loadHonorRequests(', 'async function loadSupplements('),
      section(html, 'function bindQueueActions(', 'bindQueueActions(document);'),
      `window.adminCalls = [];
       window.confirmCalls = [];
       window.adminPost = async (url, payload) => {
         window.adminCalls.push([url, payload]);
         return false;
       };
       window.IridescentlyFeedback = {
         confirmDialog: async options => {
           window.confirmCalls.push(options);
           return true;
         },
       };
       window.fetch = async () => ({
         ok: true,
         json: async () => ({requests: [{
           id: 88, kind: 'local', uid: 'u88', name: '改名测试',
           request_type: 'rename', old_alias: '旧王', alias: '新王',
           old_reason: '旧理由', reason: '新理由',
           created_at: '2026-01-03T00:00:00+08:00',
         }]}),
       });
       bindQueueActions(document);`,
    ].join('\n')});

    await page.evaluate(() => loadHonorRequests());
    const text = await page.locator('#honorBox').textContent();
    assert.match(text, /改名/);
    assert.match(text, /旧别称：旧王 → 新别称：新王/);
    assert.match(text, /旧理由：旧理由；新理由：新理由/);

    const button = page.locator('#honorBox button[data-approve="true"]');
    assert.equal(await button.textContent(), '通过改名');
    assert.equal(await button.getAttribute('data-request-type'), 'rename');
    await button.click();
    await page.waitForFunction(() => window.adminCalls.length === 1);

    const observed = await page.evaluate(() => ({
      confirm: window.confirmCalls[0],
      call: window.adminCalls[0],
    }));
    assert.equal(observed.confirm.title, '妖王改名申请');
    assert.match(observed.confirm.message, /通过改名该改名申请/);
    assert.deepEqual(observed.call, ['/api/admin/honor/decide', {id: 88, approve: true}]);

    console.log('PASS 馆长端改名：标签、旧新值、理由、按钮、审核动作');
  } finally {
    await browser.close();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
