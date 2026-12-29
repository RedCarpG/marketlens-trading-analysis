// core/entrylog.js：开仓那一刻的条件单（只用开仓前已收盘的K线，和 entryCheck 一致）、缺数据时不记、分组统计
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('./load-core');

const NOW = Date.UTC(2026, 9, 23, 13, 7, 0),
  get = loadCore(NOW),
  [TFS, EN_TFS, ENTRY_NEAR, demoAll, entryAt, entryCls, entryShort, entryStats, entryCheck, analyzeMTF, ctx, nxt] = [
    'TFS', 'EN_TFS', 'ENTRY_NEAR', 'demoAll', 'entryAt', 'entryCls', 'entryShort', 'entryStats', 'entryCheck', 'analyzeMTF', 'ctx', 'nxt',
  ].map(get),
  plain = v => JSON.parse(JSON.stringify(v)),
  all = demoAll({ sym: 'GC', base: 2650 }),
  at = i => {
    const b = all['1h'][all['1h'].length - i];
    return { isBuy: true, openTs: b.timestamp + 20 * 60e3, openRate: b.close };
  };

test('entryAt：每个周期都和用开仓前已收盘的K线直接跑 entryCheck 一样，并记下当时的门槛', () => {
  let seen = 0;
  for (const i of [3, 20, 47, 90, 150]) {
    const t = at(i),
      { tfs, stale } = entryAt(t, all),
      Cx = {};
    assert.equal(stale, false);
    for (const k of TFS) {
      const bs = all[k].filter(x => nxt(k, x.timestamp) <= t.openTs).slice(-600);
      if (bs.length) Cx[k] = ctx(k, bs);
    }
    for (const T of Object.keys(tfs)) {
      const e = entryCheck({ tf: T, m: analyzeMTF(T, Cx, t.openRate), px: t.openRate }),
        r = tfs[T];
      assert.deepEqual([r.want, r.n, r.place, r.candle, r.near], [e.want, e.n, e.steps.place.ok, e.steps.candle.ok, ENTRY_NEAR]);
      seen++;
    }
  }
  assert.ok(seen >= 10);
});

test('entryAt：开仓之后的K线怎么变都不影响结果', () => {
  const t = at(30),
    cut = {};
  for (const k of TFS) cut[k] = all[k].map(b => (nxt(k, b.timestamp) > t.openTs ? { ...b, high: b.high * 3, low: b.low / 3, close: b.close * 2 } : b));
  assert.deepEqual(plain(entryAt(t, cut)), plain(entryAt(t, all)));
});

test('entryAt：大周期缺数据、K线没更新到开仓、中间有缺口时不记，不拿不全的数据硬算', () => {
  const t = at(30),
    without = k => Object.fromEntries(Object.entries(all).filter(([f]) => f !== k));
  assert.deepEqual(Object.keys(entryAt(t, all).tfs), [...EN_TFS]);
  assert.deepEqual(Object.keys(entryAt(t, without('1w')).tfs), []);
  assert.deepEqual(Object.keys(entryAt(t, without('4h')).tfs), ['1d']);
  /* 1h 停在开仓前 10 根：标 stale，1h 不记，别的照记 */
  const old = { ...all, '1h': all['1h'].filter(b => b.timestamp < t.openTs - 10 * 36e5) },
    s = entryAt(t, old);
  assert.equal(s.stale, true);
  assert.deepEqual(Object.keys(s.tfs), ['1d', '4h']);
  /* 1h 中间缺了 8 天 */
  const hole = { ...all, '1h': all['1h'].filter(b => b.timestamp < t.openTs - 8 * 864e5 || b.timestamp > t.openTs - 60e3 * 21) },
    h = entryAt(t, hole);
  assert.equal(h.stale, false);
  assert.ok(!h.tfs['1h']);
  assert.deepEqual(plain(entryAt(t, {})), { tfs: {}, stale: false });
});

test('entryCls / entryShort：和大周期反着做时，满足几项都算反向', () => {
  const r = (want, n) => ({ want, n });
  assert.deepEqual([3, 2, 1].map(n => entryCls(r(1, n), true)), ['all', 'nocandle', 'noplace']);
  assert.deepEqual([entryCls(r(1, 3), false), entryCls(r(-1, 3), false), entryCls(r(0, 0), true)], ['against', 'all', 'none']);
  assert.deepEqual([entryShort(r(1, 2), true), entryShort(r(1, 2), false), entryShort(r(0, 0), true)], ['2/3', '反向', '没方向']);
});

test('entryStats：只统计已平仓的；笔数、胜率、净盈亏对得上，没有记录的单独数', () => {
  const mk = (n, want, isBuy, net, tf = '4h') => ({ t: { isBuy, closeTs: net == null ? null : 1, netProfit: net }, tfs: { [tf]: { want, n } } }),
    st = entryStats([mk(3, 1, true, 50), mk(1, 1, true, -20), mk(1, -1, false, 10), mk(2, 1, false, -40), mk(3, 1, true, null), mk(1, 1, true, 5, '1h')]),
    h4 = st.find(s => s.tf == '4h');
  assert.deepEqual(plain(h4.groups).map(g => [g.key, g.n, g.win, g.net]), [
    ['all', 1, 1, 50],
    ['noplace', 2, 1, -10],
    ['against', 1, 0, -40],
  ]);
  assert.deepEqual([h4.n, h4.miss, h4.top.key], [4, 1, 'noplace']);
  assert.equal(st.find(s => s.tf == '1d').n, 0);
  assert.equal(entryStats([mk(3, 1, true, 5), mk(1, 1, true, 5)]).find(s => s.tf == '4h').top, null); // 并列时不说最常见
});
