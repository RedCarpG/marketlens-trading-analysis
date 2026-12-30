const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const lay = new Function(fs.readFileSync(path.join(__dirname, '../web/js/lablay.js'), 'utf8') + ';return layLabels')();
const o = { G: 21, lo: 8, hi: 700 };
const gaps = r => r.slice(1).map((l, i) => l.ay - r[i].ay);

test('不挤的标签留在自己的价位上', () => {
  assert.deepStrictEqual(
    lay(
      [
        { y: 300, pri: 0 },
        { y: 100, pri: 0 },
      ],
      o
    ).map(l => l.ay),
    [100, 300]
  );
});
test('两条挨着时各让一半，不收', () => {
  const r = lay(
    [
      { y: 100, pri: 0 },
      { y: 104, pri: 0 },
    ],
    o
  );
  assert.deepStrictEqual(
    r.map(l => l.ay),
    [91.5, 112.5]
  );
});
test('持仓离触发K线很近：收起支撑阻力和参考入场，我的三条都在、离价位不远', () => {
  const r = lay(
    [
      [171, 3, '我的止损'],
      [174.5, 0, '阻力'],
      [183.5, 1, '参考入场'],
      [186, 3, '持仓'],
      [192.4, 0, '支撑'],
      [199.5, 3, '我的止盈'],
      [219, 2, '参考止损'],
    ].map(([y, pri, id]) => ({ y, pri, id })),
    o
  );
  assert.deepStrictEqual(
    r.map(l => l.id),
    ['我的止损', '持仓', '我的止盈', '参考止损']
  );
  assert.ok(gaps(r).every(g => g >= 21 - 1e-9));
  assert.ok(r.every(l => Math.abs(l.ay - l.y) <= 10.5));
});
test('同一价位很多笔持仓：一条都不收，也不重叠、不出界', () => {
  const r = lay(
    Array.from({ length: 12 }, () => ({ y: 690, pri: 3 })),
    o
  );
  assert.strictEqual(r.length, 12);
  assert.ok(gaps(r).every(g => g >= 21 - 1e-9));
  assert.ok(r[0].ay >= 8 && r[11].ay <= 700);
});
