const test = require('node:test');
const assert = require('node:assert');
const { signals, trade, EXITS, RULES } = require('../tools/rule-study');
const { walk } = require('../tools/entry-study');

test('只用当时已收盘的K线：把后面的行情截掉，前面的触发不变', () => {
  const all = walk(3, '4h', 1500),
    cut = all['4h'][1000].timestamp,
    /* 截到第 1000 根刚收盘：还没走完的日线、周线也去掉最后一根 */
    part = { '4h': all['4h'].slice(0, 1001), '1d': all['1d'].filter(b => b.timestamp + 864e5 <= cut + 144e5) },
    a = signals(all, '4h').S.filter(s => s.i <= 1000),
    b = signals(part, '4h').S;
  assert.deepStrictEqual(b, a);
});
test('同一时间只拿一笔；后一段的行情不会漏进前一段', () => {
  const all = walk(4, '1d', 2000),
    sg = signals(all, '1d'),
    to = all['1d'][1500].timestamp;
  for (const r in RULES) {
    const x = trade(sg, r, EXITS.trail, {}, 0, to),
      after = all['1d'].map((b, i) => (i >= 1500 ? { ...b, open: 1, high: 1, low: 1, close: 1 } : b)),
      y = trade({ B: after, S: sg.S }, r, EXITS.trail, {}, 0, to);
    assert.deepStrictEqual(x, y);
    assert.ok(x.every((t, i) => !i || t.ts > x[i - 1].ts));
  }
});
test('做多和做空的规则是对称的：行情上下翻转，触发的K线一样、方向相反', () => {
  const all = walk(5, '1d', 1200),
    flip = Object.fromEntries(
      Object.entries(all).map(([k, v]) => [
        k,
        v.map(b => ({ ...b, open: 1e5 - b.open, high: 1e5 - b.low, low: 1e5 - b.high, close: 1e5 - b.close })),
      ])
    ),
    f = (x, s) => signals(x, '1d').S.map(q => [q.d * s || 0, q.r]),
    p = f(all, 1),
    n = f(flip, -1);
  const diff = p.filter((v, i) => JSON.stringify(v) !== JSON.stringify(n[i])).length;
  assert.ok(diff <= 3, `${diff} 根不一样`); // 浮点误差留一点余地
});
