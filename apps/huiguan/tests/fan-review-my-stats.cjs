// Unit checks for the reviewer personal stats panel: isolation, tab pause, dedup and null rate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'fan.html'), 'utf8');
const ids = [
  'reviewDesk', 'reviewQueueTab', 'reviewStatsTab', 'reviewQueuePanel', 'reviewStatsPanel',
  'myStatsPeriod', 'myStatsRefresh', 'myStatsStatus', 'myStatsLabelTotal', 'myStatsTotal',
  'myStatsApprove', 'myStatsReject', 'myStatsRate',
  'myStatsSummary', 'myStatsSince', 'reviewRefresh',
];
const elements = {};
for (const id of ids) {
  elements[id] = {
    id, hidden: id === 'reviewStatsPanel', textContent: '', disabled: false,
    tabIndex: id === 'reviewStatsTab' ? -1 : 0, value: id === 'myStatsPeriod' ? 'all' : '',
    style: {}, attrs: {}, handlers: {}, focused: false,
    setAttribute(k, v) { this.attrs[k] = String(v); },
    addEventListener(type, cb) { (this.handlers[type] ||= []).push(cb); },
    focus() { this.focused = true; },
  };
}

let queueLoads = 0;
let statsRequests = [];
let releaseStats = null;
let failNext = false;
const getJSON = async (url) => {
  statsRequests.push(url);
  if (failNext) { failNext = false; throw new Error('network down'); }
  return new Promise(resolve => { releaseStats = () => resolve(responses.shift()); });
};
const responses = [];
const context = vm.createContext({
  $: id => elements[id],
  canReview: true,
  document: { visibilityState: 'visible', addEventListener() {} },
  window: { addEventListener() {} },
  setInterval: () => 0,
  AbortSignal,
  getJSON,
  loadQueue: () => { queueLoads++; },
  console,
});

const syncSrc = html.slice(html.indexOf('function syncQueueIfVisible()'), html.indexOf("// ====== 我的审核统计"));
const statsSrc = html.slice(html.indexOf("// ====== 我的审核统计"), html.indexOf('// ====== 共创：'));
vm.runInContext(`var reviewDeskView = 'queue';\n${syncSrc}\n${statsSrc}`, context);

(async () => {
  elements.reviewDesk.open = true;
  context.syncQueueIfVisible();
  assert.equal(queueLoads, 1, 'queue polls in queue view');

  // Switching to stats fetches once and pauses queue polling.
  responses.push({ period: 'all', review_count: 10, approve_count: 6, reject_count: 4, approve_rate: 0.6, card_count: 9,
    tracked_since: '2026-12-01T10:00:00+08:00', today: { review_count: 2, approve_count: 1, reject_count: 1, approve_rate: 0.5, card_count: 1 } });
  elements.reviewStatsTab.handlers.click[0]();
  context.syncQueueIfVisible();
  assert.equal(queueLoads, 1, 'queue stops polling while stats tab is active');
  assert.equal(elements.reviewQueuePanel.hidden, true);
  assert.equal(elements.reviewStatsPanel.hidden, false);
  assert.equal(statsRequests.length, 1);
  await new Promise(resolve => setTimeout(resolve, 0));
  releaseStats();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(elements.myStatsTotal.textContent, '10');
  assert.equal(elements.myStatsSummary.textContent, '今日：2 次（通过 1 · 拒绝 1）｜涉及 9 份不同稿件');
  assert.equal(elements.myStatsApprove.textContent, '6');
  assert.equal(elements.myStatsReject.textContent, '4');
  assert.equal(elements.myStatsRate.textContent, '60.0%');
  assert.doesNotMatch(html, /myStatsBar/);

  elements.reviewQueueTab.handlers.click[0]();
  assert.equal(elements.reviewQueuePanel.hidden, false);
  assert.equal(queueLoads, 2, 'returning to queue view refreshes once');
  elements.reviewStatsTab.handlers.click[0]();
  assert.equal(statsRequests.length, 2, 're-opening fetches decisions made on other devices');
  responses.push({ period: 'all', review_count: 11, approve_count: 7, reject_count: 4 });
  releaseStats();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements.myStatsTotal.textContent, '11');

  // Rapid refresh clicks while busy do not issue parallel requests.
  elements.myStatsPeriod.value = '7d';
  const p1 = context.loadMyStats();
  const p2 = context.loadMyStats();
  assert.equal(statsRequests.length, 3, 'only one in-flight stats request while busy');
  assert.equal(elements.myStatsRefresh.disabled, true);
  responses.push({ period: '7d', review_count: 0, approve_count: 0, reject_count: 0, approve_rate: null, card_count: 0,
    tracked_since: null, today: { review_count: 2, approve_count: 1, reject_count: 1 } });
  releaseStats();
  await Promise.all([p1, p2]);
  assert.equal(elements.myStatsLabelTotal.textContent, '近 7 天审核');
  assert.match(elements.myStatsSummary.textContent, /^今日：2 次/);
  assert.equal(elements.myStatsRate.textContent, '—', 'zero decisions renders dash, not 0%');
  assert.equal(elements.myStatsRefresh.disabled, false);

  // A slow response must never overwrite the last period selected.
  elements.myStatsPeriod.value = 'all';
  const slow = context.loadMyStats();
  elements.myStatsPeriod.value = '30d';
  elements.myStatsPeriod.handlers.change[0]();
  assert.equal(statsRequests.length, 4);
  responses.push({ period: 'all', review_count: 99 }, { period: '30d', review_count: 8 });
  releaseStats();
  await new Promise(resolve => setImmediate(resolve));
  assert.match(statsRequests.at(-1), /period=30d$/);
  assert.notEqual(elements.myStatsTotal.textContent, '99');
  releaseStats();
  await slow;
  assert.equal(elements.myStatsTotal.textContent, '8');
  assert.equal(elements.myStatsLabelTotal.textContent, '近 30 天审核');

  // A failed range change restores the range matching the visible numbers.
  elements.myStatsPeriod.value = '7d';
  failNext = true;
  await context.loadMyStats();
  assert.equal(elements.myStatsPeriod.value, '30d');

  // Error keeps the UI usable and restores the button.
  failNext = true;
  await context.loadMyStats();
  assert.match(elements.myStatsStatus.textContent, /读取失败/);
  assert.equal(elements.myStatsRefresh.disabled, false);

  // Re-selecting the active tab is a no-op; keyboard ArrowRight switches from queue to stats and moves focus.
  const beforeSwitch = queueLoads;
  elements.reviewQueueTab.handlers.click[0]();
  elements.reviewQueueTab.handlers.click[0]();
  assert.equal(queueLoads - beforeSwitch, 1, 'switch back refreshes once; re-selecting active tab adds nothing');
  elements.reviewQueueTab.handlers.keydown[0]({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(elements.reviewStatsTab.focused, true);
  responses.push({ period: '30d', review_count: 8 });
  releaseStats();
  await new Promise(resolve => setImmediate(resolve));
  const beforeResume = statsRequests.length;
  context.refreshReviewDesk();
  assert.equal(statsRequests.length, beforeResume + 1);
  responses.push({ period: '30d', review_count: 9 });
  releaseStats();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(elements.myStatsTotal.textContent, '9');
  assert.equal(elements.reviewQueueTab.attrs['aria-selected'], 'false');
  assert.equal(elements.reviewStatsTab.attrs['aria-selected'], 'true');

  assert.match(html, /id="reviewStatsTab"[^>]*aria-controls="reviewStatsPanel"/);
  assert.match(html, /id="reviewStatsPanel"[^>]*role="tabpanel"/);
  console.log('PASS my review stats: tab switching, polling pause, auto-refresh/dedup, busy guard, null rate and keyboard');
})().catch(error => { console.error(error); process.exitCode = 1; });
