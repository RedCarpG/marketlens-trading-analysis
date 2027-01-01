const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('./load-core');
const NOW = Date.UTC(2026, 11, 30, 14, 40);
const get = loadCore(NOW),
  sizePlan = get('sizePlan'),
  exitFacts = get('exitFacts'),
  stopSpots = get('stopSpots');
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-9, `${a} ≠ ${b}`);

test('sizePlan：数量乘止损距离正好等于最多亏的钱；方向看止损在哪一边', () => {
  const a = sizePlan({ risk: 100, entry: 4300, stop: 4240, cap: 2000, atr: 60, target: 4330 });
  assert.equal(a.dir, 1);
  near(a.units * 60, 100);
  near(a.notional, (100 / 60) * 4300);
  near(a.lev, a.notional / 2000);
  near(a.pct, 0.05);
  near(a.own.units * 4300, 2000); // 不用杠杆时买满本金
  near(a.own.loss, (2000 / 4300) * 60);
  near(a.rr, 0.5);
  near(a.gain, 50);
  const b = sizePlan({ risk: 100, entry: 4300, stop: 4360, target: 4200 });
  assert.equal(b.dir, -1);
  near(b.rr, 100 / 60);
  assert.equal(b.lev, null);
  assert.equal(sizePlan({ risk: 100, entry: 4300, stop: 4360, target: 4400 }).rr, null); // 目标在反方向
});
test('sizePlan：本金够时不提杠杆；止损太近、太远会提醒', () => {
  assert.equal(sizePlan({ risk: 10, entry: 100, stop: 90, cap: 1000 }).own, null);
  const w = s => sizePlan({ risk: 10, entry: 100, stop: s, atr: 2 }).warn;
  assert.equal(w(99.5), 'tight');
  assert.equal(w(97), null);
  assert.equal(w(90), 'wide');
});
test('sizePlan：没填全返回空的 err；填得不合理说明原因', () => {
  for (const o of [{}, { risk: 0, stop: 90 }, { risk: 10 }, { risk: -1, stop: 90 }, { risk: NaN, stop: 90 }])
    assert.equal(sizePlan({ entry: 100, ...o }).err, '');
  assert.match(sizePlan({ risk: 10, entry: 100, stop: 100 }).err, /一样/);
  assert.match(sizePlan({ risk: 10, entry: 4300, stop: 43 }).err, /太远/); // 少打两位
  assert.match(sizePlan({ risk: 10, entry: 100, stop: 90, cap: 5 }).err, /本金/);
});
test('stopSpots：取离现价最近的一条，放在外面 0.25 个 ATR；没有就是 null', () => {
  const s = stopSpots({ sup: [{ p: 90 }, { p: 95 }], res: [] }, 4);
  near(s.long.p, 94);
  assert.equal(s.short, null);
});

const H = 36e5,
  T0 = NOW - 10 * H,
  bar = (i, o, h, l, c) => ({ timestamp: T0 + i * H, open: o, high: h, low: l, close: c }),
  M = (o = {}) => ({
    want: 1,
    conf: 0,
    t: { a: { a: 2 } },
    L: [{ p: 110, tfs: ['1d', '1h'], touch: 3, top: '1d' }],
    ...o,
  }),
  P = (o = {}) => ({ isBuy: true, openTs: T0 + 1, openRate: 100, units: 2, sl: 96, tp: 0, ...o }),
  run = (o = {}) => exitFacts({ p: P(), px: 102, m: M(), tf: '1h', bars: [], path: [], now: NOW, ...o }),
  it = (r, k) => r.items.find(i => i.k == k);
test('exitFacts：止损没设、远端默认算没设；倍数按开仓价到止损的距离', () => {
  const a = run();
  near(a.r, 0.5);
  assert.equal(it(a, 'stop').s, 'ok');
  near(it(a, 'stop').pnl, -8);
  for (const sl of [0, 40]) {
    const b = run({ p: P({ sl }) });
    assert.equal(it(b, 'stop').s, 'warn');
    assert.equal(b.r, null);
  }
  /* 止损已经移到赚钱的一侧：还是设了，只是没有初始风险可比 */
  const c = run({ p: P({ sl: 101 }) });
  assert.equal(it(c, 'stop').s, 'ok');
  assert.equal(c.r, null);
  near(it(c, 'stop').pnl, 2);
});
test('exitFacts：大周期方向和持仓同向、相反、没方向；做空对称', () => {
  assert.equal(it(run(), 'trend').s, 'ok');
  assert.equal(it(run({ m: M({ want: -1 }) }), 'trend').s, 'warn');
  assert.equal(it(run({ m: M({ conf: 1 }) }), 'trend').s, 'none');
  const s = run({ p: P({ isBuy: false, sl: 104 }), px: 98, m: M({ want: -1 }) });
  assert.equal(it(s, 'trend').s, 'ok');
  near(s.r, 0.5);
});
test('exitFacts：入场时靠着的价位，已收盘越过 0.25 个 ATR 才算破；没靠着价位就不列', () => {
  const rec = { want: 1, place: 'ok', lv: { price: 99 } },
    go = (c, r = rec) => it(run({ rec: r, bars: [bar(1, 99, 99, 97, c)] }), 'base');
  assert.equal(go(98.6).lost, false);
  assert.equal(go(98.4).lost, true);
  assert.equal(go(98, { ...rec, place: 'wait' }), undefined);
  assert.equal(go(98, { ...rec, want: -1 }), undefined);
  assert.equal(go(98, null), undefined);
  /* 还没收盘的那根不算 */
  assert.equal(it(run({ rec, bars: [bar(10, 99, 99, 90, 90)] }), 'base').lost, false);
});
test('exitFacts：走到过哪不看开仓那根；赚过 1 个 ATR 又变成亏的才提醒', () => {
  const path = [bar(0, 100, 150, 90, 100), bar(1, 100, 106, 99, 101)];
  near(it(run({ path }), 'path').bestR, 1.5);
  assert.equal(it(run({ path }), 'path').s, 'none');
  assert.equal(it(run({ path, px: 99 }), 'path').s, 'warn');
  assert.equal(it(run({ path: [bar(1, 100, 101, 99, 100)], px: 99 }), 'path').s, 'none');
});
test('exitFacts：前面的价位、24 小时内的事件、要留意几处', () => {
  near(it(run(), 'ahead').lv.price, 110);
  assert.equal(it(run({ p: P({ isBuy: false, sl: 104 }) }), 'ahead').lv, null);
  const ev = d => run({ events: [{ ts: NOW + d * H, name: 'CPI' }] });
  assert.equal(it(ev(25), 'event'), undefined);
  assert.equal(it(ev(-1), 'event'), undefined);
  assert.equal(ev(2).n, 1);
  assert.equal(run({ p: P({ sl: 0 }), m: M({ want: -1 }) }).n, 2);
});
