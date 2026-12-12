import assert from 'node:assert/strict';
import test from 'node:test';
import {balanceOf, type CardBalance} from './cardBalance';
import {buildCardBalanceProposal} from './cardBalanceProposal';
import {baseCardById} from './content';

const card = baseCardById('claw')!;
const current = {...balanceOf(card), cost: 2, effect: {damage: 11}};

test('builds a same-origin work-order fragment with effective values, exact ID and revision', () => {
  const next: CardBalance = {...current, cost: 3, target: 'all', condition: 'belowHalf', exhaust: true,
    effect: {damage: 0, draw: 1}};
  const draft = buildCardBalanceProposal(card, current, next, 42)!;
  const url = new URL(draft.href, 'https://example.invalid/app/modules/cards/');
  assert.equal(url.origin, 'https://example.invalid');
  assert.equal(url.pathname, '/art-orders/');
  assert.equal(url.search, '');
  const params = new URLSearchParams(url.hash.slice(1));
  assert.deepEqual([...params.keys()], ['title', 'acceptance']);
  assert.equal(params.get('title'), '灵卡调参建议 · 利爪（claw）');
  assert.equal(params.get('acceptance'), draft.acceptance);
  for (const detail of ['卡牌 ID：claw', '当前数值配置修订：42', '灵力消耗：2 → 3', '伤害：11 → 0', '抽牌：0 → 1',
    '作用目标：单个敌人 → 全部敌人', '出牌条件：无额外条件 → 生命低于一半', '使用后消耗：否 → 是', '验收标准']) {
    assert.ok(draft.acceptance.includes(detail), detail);
  }
});

test('suppresses unchanged and unversioned drafts, and rejects invalid effects', () => {
  assert.equal(buildCardBalanceProposal(card, current, {...current, effect: {...current.effect, draw: 0}}, 0), null);
  assert.equal(buildCardBalanceProposal(card, current, {...current, cost: 3}, null), null);
  assert.throws(() => buildCardBalanceProposal(card, current, {...current, cost: 11}, 0), /灵力消耗/);
  assert.throws(() => buildCardBalanceProposal(card, current, {...current, effect: {recall: 1}}, 0), /不支持的效果/);
});
