import {EFFECT_FIELDS, validateBalance, type CardBalance} from './cardBalance';
import type {Card} from './types';

export const TARGET_LABELS = {single: '单个敌人', all: '全部敌人'};
export const CONDITION_LABELS = {none: '无额外条件', belowHalf: '生命低于一半', attacksOnly: '手牌全为攻击牌'};

export function buildCardBalanceProposal(
  base: Card, current: CardBalance, next: CardBalance, revision: number | null,
) {
  if (revision === null || !Number.isSafeInteger(revision) || revision < 0) return null;
  const before = validateBalance(current, base);
  const after = validateBalance(next, base);
  const changes: string[] = [];
  function changed(label: string, oldValue: number | string, newValue: number | string) {
    if (oldValue !== newValue) changes.push(`${label}：${oldValue} → ${newValue}`);
  }
  changed('灵力消耗', before.cost, after.cost);
  changed('作用目标', TARGET_LABELS[before.target], TARGET_LABELS[after.target]);
  changed('出牌条件', CONDITION_LABELS[before.condition], CONDITION_LABELS[after.condition]);
  changed('使用后消耗', before.exhaust ? '是' : '否', after.exhaust ? '是' : '否');
  for (const {key, label} of EFFECT_FIELDS) {
    changed(label, before.effect[key] ?? 0, after.effect[key] ?? 0);
  }
  if (!changes.length) return null;

  const title = `灵卡调参建议 · ${base.name}（${base.id}）`;
  const mode = base.id.startsWith('six-') ? '六系试炼' : '旅途';
  const acceptance = [
    `卡牌 ID：${base.id}`,
    `当前数值配置修订：${revision}`,
    '建议修改：',
    ...changes.map(change => `- ${change}`),
    '验收标准：',
    '1. 开始前核对修订与各字段原值。如果配置已更新，重新核对差异。',
    `2. 在测试环境使用新开的${mode}验证该卡。图鉴与实战的扣费、目标、触发条件及结算数值符合上述差异。`,
    '3. 按受影响规则覆盖适用和不适用的情况，确认同卡其他效果及精进规则保持原样。附配置修订与测试结果。',
  ].join('\n');
  return {title, acceptance, href: `/art-orders/#${new URLSearchParams({title, acceptance})}`};
}
