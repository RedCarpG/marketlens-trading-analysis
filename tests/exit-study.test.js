const test = require('node:test');
const assert = require('node:assert');
const { entries, boot } = require('../tools/exit-study');
const { walk } = require('../tools/entry-study');

test('同一批入场，每种出场都有结果，最长 100 根', () => {
  const e = entries(walk(2, '1d', 1500), '1d', {});
  assert.ok(e.length > 100);
  for (const x of e) for (const v of Object.values(x.r)) assert.ok(Number.isFinite(v.R) && v.bars <= 100);
});
test('同一时间的不同品种一起重抽：完全相同的两个品种不会让区间变窄', () => {
  const g = entries(walk(2, '1d', 3000), '1d', {}),
    f = r => r.r.移动3.R,
    a = boot([g], f, '1d', 0.025, 500),
    b = boot([g, g], f, '1d', 0.025, 500);
  assert.deepStrictEqual(a, b);
});
