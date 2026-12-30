// Unit checks for the reviewer personal stats panel: isolation, tab pause, dedup and null rate.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const html = fs.readFileSync(path.join(__dirname, '..', 'fan.html'), 'utf8');
const ids = [
  'reviewDesk', 'reviewQueueTab', 'reviewStatsTab', 'reviewQueuePanel', 'reviewStatsPanel',
  'myStatsPeriod', 'myStatsRefresh', 'myStatsStatus', 'myStatsToday', 'myStatsLabelTotal', 'myStatsTotal',
  'myStatsApprove', 'myStatsReject', 'myStatsRate', 'myStatsBar', 'myStatsBarApprove',
  'myStatsSummary', 'myStatsSince', 'reviewRefresh',
];
const elements = {};
for (const id of ids) {
  elements[id] = {
    id, hidden: id === 'reviewStatsPanel' || id === 'myStatsBar', textContent: '', disabled: false,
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

  // Switch to stats: fetch once, repeated switch without changes uses cached data.
  responses.push({ period: 'all', review_count: 10, approve_count: 6, reject_count: 4, approve_rate: 0.6, card_count: 9,
    tracked_since: '2026-12-01T10:00:00+08:00', today: { review_count: 2, approve_count: 1, reject_count: 1 } });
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
  assert.equal(elements.myStatsToday.textContent, '2');
  assert.equal(elements.myStatsApprove.textContent, '6');
  assert.equal(elements.myStatsReject.textContent, '4');
  assert.equal(elements.myStatsRate.textContent, '60.0%');
  assert.equal(elements.myStatsBarApprove.style.width, '60.00%');

  elements.reviewQueueTab.handlers.click[0]();
  assert.equal(elements.reviewQueuePanel.hidden, false);
  assert.equal(queueLoads, 2, 'returning to queue view refreshes once');
  elements.reviewStatsTab.handlers.click[0]();
  assert.equal(statsRequests.length, 1, 're-opening stats without new decisions reuses loaded data');

  // Rapid refresh clicks while busy do not issue parallel requests.
  elements.myStatsPeriod.value = '7d';
  const p1 = context.loadMyStats(true);
  const p2 = context.loadMyStats(true);
  assert.equal(statsRequests.length, 2, 'only one in-flight stats request while busy');
  assert.equal(elements.myStatsRefresh.disabled, true);
  responses.push({ period: '7d', review_count: 0, approve_count: 0, reject_count: 0, approve_rate: null, card_count: 0,
    tracked_since: null, today: { review_count: 2, approve_count: 1, reject_count: 1 } });
  releaseStats();
  await Promise.all([p1, p2]);
  assert.equal(elements.myStatsLabelTotal.textContent, '近 7 天审核');
  assert.equal(elements.myStatsToday.textContent, '2', 'today card stays today-only even when range changes');
  assert.equal(elements.myStatsRate.textContent, '—', 'zero decisions renders dash, not 0%');
  assert.equal(elements.myStatsBar.hidden, true);
  assert.equal(elements.myStatsRefresh.disabled, false);

  // Error keeps the UI usable and restores the button.
  failNext = true;
  await context.loadMyStats(true);
  assert.match(elements.myStatsStatus.textContent, /读取失败/);
  assert.equal(elements.myStatsRefresh.disabled, false);

  // Re-selecting the active tab is a no-op; keyboard ArrowRight switches from queue to stats and moves focus.
  const beforeSwitch = queueLoads;
  elements.reviewQueueTab.handlers.click[0]();
  elements.reviewQueueTab.handlers.click[0]();
  assert.equal(queueLoads - beforeSwitch, 1, 'switch back refreshes once; re-selecting active tab adds nothing');
  elements.reviewQueueTab.handlers.keydown[0]({ key: 'ArrowRight', preventDefault() {} });
  assert.equal(elements.reviewStatsTab.focused, true);
  assert.equal(elements.reviewQueueTab.attrs['aria-selected'], 'false');
  assert.equal(elements.reviewStatsTab.attrs['aria-selected'], 'true');

  assert.match(html, /id="reviewStatsTab"[^>]*aria-controls="reviewStatsPanel"/);
  assert.match(html, /id="reviewStatsPanel"[^>]*role="tabpanel"/);
  console.log('PASS my review stats: tab switching, polling pause, cache/dedup, busy guard, null rate and keyboard');
})().catch(error => { console.error(error); process.exitCode = 1; });
