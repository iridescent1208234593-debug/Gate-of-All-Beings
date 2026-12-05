/**
 * 自下而上的分支地图：参照 MarkovJunior 的重写生长思路——每层是一排生长中的路径，
 * 向上直行、从两端分叉、相邻路径合流，顶层收束成守门者。每张地图 20–30 个节点。
 */
export interface GrownNode { id: string; floor: number; lane: number; from: string[] }
export interface MapLike { id: string; floor: number; lane: number; from?: string[]; kind?: string }

export const MAP_LANES = 5;
/** 节点在 400 宽的 SVG 中的横坐标；旧存档车道更少时传 lanes 居中铺开。 */
export const laneX = (lane: number, lanes = MAP_LANES) => 50 + lane * 300 / Math.max(1, lanes - 1);
/** 节点自下而上的纵坐标：起点在最底下。 */
export const mapY = (floor: number, floors: number) => 50 + (floors - 1 - floor) * 100;

/** 从 start 再走 n 层（每层最多加宽 2）能达到的最大总宽度。 */
function stepMax(n: number, start: number) {
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += Math.min(MAP_LANES, start + i * 2);
  return sum;
}
/** 从 start 再走 n 层（每层最多收窄 2 直到 1）能达到的最小总宽度。 */
function stepMin(n: number, start: number) {
  let sum = 0;
  for (let i = 1; i <= n; i++) sum += Math.max(1, start - i * 2);
  return sum;
}

/** 每层宽度：先在可行范围内抽总数，再逐层选一个不会把剩余层数逼死的宽度。 */
function planWidths(seed: () => number, floors: number, min: number, max: number) {
  const n = floors - 2;
  const low = Math.max(min, 2 + n), high = Math.max(low, Math.min(max, 2 + stepMax(n, 1)));
  const total = low + Math.floor(seed() * (high - low + 1));
  const widths: number[] = [];
  let left = total - 2, prev = 1;
  for (let i = 0; i < n; i++) {
    const rest = n - i - 1, options: number[] = [];
    for (let w = Math.max(1, prev - 2); w <= Math.min(MAP_LANES, prev + 2); w++) {
      const after = left - w;
      if (after >= stepMin(rest, w) && after <= stepMax(rest, w)) options.push(w);
    }
    const w = options[Math.min(options.length - 1, Math.floor(seed() * options.length))];
    widths.push(w); left -= w; prev = w;
  }
  return widths;
}

export function growMap(seed: () => number, floors: number, min = 20, max = 30): GrownNode[] {
  const widths = planWidths(seed, floors, min, max);
  let row: GrownNode[] = [{ id: `0-${Math.floor(MAP_LANES / 2)}`, floor: 0, lane: Math.floor(MAP_LANES / 2), from: [] }];
  const nodes = [...row];
  for (let f = 1; f < floors - 1; f++) {
    let next: GrownNode[] = row.map(n => ({ id: `${f}-${n.lane}`, floor: f, lane: n.lane, from: [n.id] }));
    const want = widths[f - 1];
    while (next.length < want) {
      const left = next[0].lane - 1, right = next[next.length - 1].lane + 1;
      if (left < 0 && right >= MAP_LANES) break;
      if (left >= 0 && (right >= MAP_LANES || seed() < 0.5))
        next = [{ id: `${f}-${left}`, floor: f, lane: left, from: [row[0].id] }, ...next];
      else
        next = [...next, { id: `${f}-${right}`, floor: f, lane: right, from: [row[row.length - 1].id] }];
    }
    while (next.length > want) {
      const i = Math.floor(seed() * (next.length - 1));
      next[i] = { ...next[i], from: [...next[i].from, ...next[i + 1].from] };
      next.splice(i + 1, 1);
      // 收掉一列后整体补位，保持车道连续。
      for (let j = i + 1; j < next.length; j++) next[j] = { ...next[j], lane: next[j].lane - 1, id: `${f}-${next[j].lane}` };
    }
    row = next;
    nodes.push(...next);
  }
  nodes.push({ id: `${floors - 1}-${Math.floor(MAP_LANES / 2)}`, floor: floors - 1, lane: Math.floor(MAP_LANES / 2), from: row.map(n => n.id) });
  return nodes;
}

/** 地图连线：新地图按生长边；旧存档没有 from 时退回相邻车道。 */
export function mapLinks<T extends MapLike>(nodes: T[]): [T, T][] {
  if (nodes.some(n => n.from)) {
    const byId = new Map(nodes.map(n => [n.id, n]));
    return nodes.flatMap(child => (child.from ?? []).flatMap(id => {
      const parent = byId.get(id);
      return parent ? [[parent, child] as [T, T]] : [];
    }));
  }
  return nodes.flatMap(a => nodes.filter(b => b.floor === a.floor + 1 && (b.kind === 'boss' || Math.abs(a.lane - b.lane) <= 1)).map(b => [a, b] as [T, T]));
}

/** 当前节点能走到的下一层节点。 */
export function nextNodes<T extends MapLike>(nodes: T[], floor: number, lane: number, last?: string): T[] {
  const grown = nodes.some(n => n.from);
  return nodes.filter(n => n.floor === floor + 1 && (grown ? (n.from ?? []).includes(last ?? '') : n.kind === 'boss' || Math.abs(n.lane - lane) <= 1));
}
