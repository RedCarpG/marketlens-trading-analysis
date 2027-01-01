// 波动范围的预估（core/range.js）：不偷看未来、说到做到、时段有用、没过检验的周期不给。
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('../core/load');
const get = loadCore();
const [rgNow, rgNext, rgReach] = ['rgNow', 'rgNext', 'rgReach'].map(get);
const H = 36e5,
  T0 = Date.UTC(2026, 0, 5);
const rng = s => () => ((s = (s * 48271) % 2147483647) - 1) / 2147483646;
/* 随机行情：sd(时刻) 给每根多大；周末不开市 */
function walk(n, sd, seed = 5, step = H) {
  const r = rng(seed),
    g = () => r() + r() + r() + r() - 2,
    out = [];
  let p = 1000;
  for (let t = T0; out.length < n; t += step) {
    if ([0, 6].includes(new Date(t).getUTCDay())) continue;
    const o = p,
      s = sd(t);
    let hi = p,
      lo = p;
    for (let k = 0; k < 8; k++) {
      p += g() * s;
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
    out.push({ timestamp: t, open: o, high: hi, low: lo, close: p, volume: 0 });
  }
  return out;
}
const busy = t => (new Date(t).getUTCHours() >= 13 && new Date(t).getUTCHours() < 17 ? 1.5 : 0.3);

test('说八成：之后真的约八成在里面，一半那条约一半', () => {
  const b = walk(2600, busy);
  let c8 = 0,
    c5 = 0,
    n = 0;
  for (let e = 1200; e < 2590; e += 7) {
    const r = rgNow(b.slice(0, e), '1h')[1],
      y = rgReach(b, e - 1, 5);
    n++;
    c8 += y <= r.r80;
    c5 += y <= r.r50;
  }
  assert.ok(Math.abs(c8 / n - 0.8) < 0.07, String(c8 / n));
  assert.ok(Math.abs(c5 / n - 0.5) < 0.08, String(c5 / n));
});

test('活跃的钟点给得宽，安静的给得窄', () => {
  const b = walk(1500, busy),
    at = h => {
      let e = b.length;
      while (new Date(b[e - 1].timestamp).getUTCHours() != h) e--;
      return rgNow(b.slice(0, e), '1h')[0].r80;
    };
  assert.ok(at(13) > at(4) * 2.5, `${at(13)} ${at(4)}`);
});

test('只用当时看得到的：后面的K线怎么变，都不影响前面那次', () => {
  const b = walk(900, busy),
    wild = b.map((x, i) => (i < 800 ? x : { ...x, high: x.high * 2, low: x.low / 2 }));
  assert.deepEqual(rgNow(b.slice(0, 800), '1h'), rgNow(wild.slice(0, 800), '1h'));
  const r = rgNow(b, '1h')[0];
  assert.equal(r.i, 899);
  assert.equal(r.px, b[899].close);
});

test('价格放大一万倍，范围也放大一万倍', () => {
  const b = walk(700, busy),
    k = b.map(x => ({ ...x, open: x.open * 1e4, high: x.high * 1e4, low: x.low * 1e4, close: x.close * 1e4 })),
    [p, q] = [rgNow(b, '1h')[1], rgNow(k, '1h')[1]];
  assert.ok(Math.abs(q.r80 / p.r80 / 1e4 - 1) < 1e-6);
});

test('到什么时候为止：照一周前的开市时间走，跨过周末', () => {
  const b = walk(700, busy);
  let e = b.length;
  while (!(new Date(b[e - 1].timestamp).getUTCDay() == 5 && new Date(b[e - 1].timestamp).getUTCHours() == 23)) e--;
  const t = rgNext(b, e - 1, 2, '1h').map(x => new Date(x).getUTCDay() + '-' + new Date(x).getUTCHours());
  assert.deepEqual([...t], ['1-0', '1-1']);
});

test('没过检验的周期、K线不够、价格不动：不给', () => {
  const b = walk(900, busy);
  for (const tf of ['15m', '1d', '1w', '1M']) assert.equal(rgNow(b, tf).length, 0);
  assert.equal(rgNow(b.slice(0, 300), '1h').length, 0);
  assert.equal(rgNow([], '1h').length, 0);
  assert.equal(
    rgNow(
      b.map(x => ({ ...x, open: 5, high: 5, low: 5, close: 5 })),
      '1h'
    ).length,
    0
  );
});

test('检验工具和页面用的是同一个算法：同样的K线给出同样的距离', () => {
  const { run } = require('../tools/range-study');
  const b = walk(1200, busy),
    o = run(b, '1h', 5, 'harS', undefined, 1194).at(-1),
    r = rgNow(b.slice(0, 1195), '1h')[1];
  assert.ok(Math.abs(o.v[1] * b[1194].close - r.r80) < 1e-9);
});
