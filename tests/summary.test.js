// core/summary.js：analyzeCandles（从K线直接得到分析）和 describeState（压成几句只有事实的话）
const test = require('node:test');
const assert = require('node:assert/strict');
const { loadCore } = require('./load-core');

const NOW = Date.UTC(2026, 9, 23, 13, 7, 0);
const get = loadCore(NOW);
const [TFS, demoAll, ctx, analyzeMTF, isKey, analyzeCandles, describeState] = [
  'TFS',
  'demoAll',
  'ctx',
  'analyzeMTF',
  'isKey',
  'analyzeCandles',
  'describeState',
].map(get);
const plain = v => JSON.parse(JSON.stringify(v));
const all = demoAll({ sym: 'GC', base: 2650 });

test('analyzeCandles 和手工拼 ctx + analyzeMTF 的结果一样；最新价默认取最后一根收盘', () => {
  for (const tf of ['1h', '1d', '1M']) {
    const C = {};
    for (const k of TFS.slice(TFS.indexOf(tf))) C[k] = ctx(k, all[k]);
    const px = all[tf].at(-1).close,
      r = analyzeCandles(tf, all);
    assert.equal(r.px, px);
    assert.deepEqual(Object.keys(r.C), plain(TFS.slice(TFS.indexOf(tf)))); // TFS 是 vm 里的数组，转成这边的再比
    assert.deepEqual(plain(r.m), plain(analyzeMTF(tf, C, px)), tf);
  }
  /* 给了最新价就用它划分支撑和阻力 */
  const px = all['1h'].at(-1).close * 1.01,
    r = analyzeCandles('1h', all, px);
  assert.equal(r.px, px);
  assert.ok(r.m.L.every(l => (l.side > 0 ? l.p <= px : l.p > px)));
});

test('analyzeCandles：只给本周期也能算；周期不认识抛错；K线不够时 m 为 null', () => {
  const one = analyzeCandles('4h', { '4h': all['4h'] });
  assert.deepEqual(Object.keys(one.C), ['4h']);
  assert.ok(one.m);
  assert.throws(() => analyzeCandles('2h', all), /周期须为/);
  const few = analyzeCandles('1d', { '1d': all['1d'].slice(-5) });
  assert.equal(few.m, null);
  assert.equal(analyzeCandles('1d', {}).px, null);
});

test('describeState：现价、各周期方向、最近的关键支撑和阻力，数字对得上', () => {
  const a = analyzeCandles('1h', all),
    d = describeState({ ...a, name: '黄金 GC' }),
    px = a.px,
    x = a.m.t.a.a,
    key = a.m.L.filter(l => isKey(l, '1h')),
    below = key.filter(l => l.p <= px).sort((u, v) => v.p - u.p)[0],
    above = key.filter(l => l.p > px).sort((u, v) => u.p - v.p)[0];
  assert.equal(d.text, d.lines.join(''));
  assert.ok(d.lines[0].startsWith(`黄金 GC 现价 ${px.toFixed(2)}`));
  /* 方向从大周期到本周期，和 ctx 的 bias 一致 */
  assert.deepEqual(
    plain(d.facts.trend.map(t => [t.tf, t.bias])),
    ['1M', '1w', '1d', '4h', '1h'].map(k => [k, a.C[k].bias])
  );
  assert.match(d.lines[1], /^各周期方向（按均线）：月线(偏多|偏空|震荡).*，1 小时(偏多|偏空|震荡)/);
  /* 支撑在现价下方、阻力在上方，是离得最近的关键价位，距离按 ATR 计 */
  for (const [f, l] of [
    [d.facts.support, below],
    [d.facts.resistance, above],
  ]) {
    if (!l) {
      assert.equal(f, null);
      continue;
    }
    assert.equal(f.price, l.p);
    assert.equal(f.atr, +(Math.abs(l.p - px) / x).toFixed(1));
    assert.ok(d.text.includes(l.p.toFixed(2)));
  }
  assert.ok(below || above, '模拟数据里至少该有一侧有关键价位');
  assert.equal(d.facts.atr, x);
  assert.equal(d.facts.asof, a.m.t.asof);
  assert.ok(d.lines[3].includes(x.toFixed(2)));
});

test('describeState：只说事实，不带评分、结论、情景和买卖用语', () => {
  for (const tf of TFS) {
    const d = describeState({ ...analyzeCandles(tf, all), name: '黄金 GC' });
    assert.doesNotMatch(d.text, /做多|做空|买入|卖出|建议|入场|止损|目标|评分|已触发|观望|看涨|看跌/, tf);
  }
});

test('describeState：就在价位上时说“就在……附近”；没有价位时照实说；K线不够时说没有分析', () => {
  const a = analyzeCandles('1h', all),
    lv = a.m.L.filter(l => isKey(l, '1h'))[0];
  /* 把现价挪到一个关键价位上（重新分析，价位的上下方跟着变） */
  const on = analyzeCandles('1h', all, lv.p),
    d = describeState({ ...on, name: '黄金 GC' });
  assert.match(d.text, new RegExp(`现价就在支撑 ${lv.p.toFixed(2)} 附近`));
  assert.equal(d.facts.support.atr, 0);
  /* 没有关键价位 */
  const none = describeState({ ...a, m: { ...a.m, L: [] }, name: '黄金 GC' });
  assert.match(none.text, /下方没有算出关键支撑；上方没有算出关键阻力/);
  assert.deepEqual([none.facts.support, none.facts.resistance], [null, null]);
  /* K线不够 */
  const few = describeState({ ...analyzeCandles('1d', { '1d': all['1d'].slice(-5) }), name: '黄金 GC' });
  assert.match(few.text, /^黄金 GC 日线已收盘的K线不够/);
  assert.equal(few.facts.atr, null);
});

test('describeState：小数位按 dp', () => {
  const eur = demoAll({ sym: 'EURUSD', base: 1.08 }),
    d = describeState({ ...analyzeCandles('1d', eur), name: '欧元/美元', dp: 5 });
  assert.match(d.lines[0], /现价 1\.\d{5}。$/);
});

/* watchPoints：四条规则各自的边界 */
const watchPoints = get('watchPoints');
const T0 = Date.UTC(2026, 11, 24, 12);
const factsOf = (trend, o = {}) => ({
  tf: '1d',
  px: 3500,
  atr: 100,
  trend: trend.map(([tf, bias, ok = true]) => ({ tf, bias, ok })),
  support: null,
  resistance: null,
  asof: T0,
  ...o,
});
const keys = o => plain(watchPoints({ now: T0, ...o })).map(p => p.k);

test('watchPoints：周期方向相反才提；震荡、K线偏少、数据不足的不算', () => {
  const got = plain(
    watchPoints({
      now: T0,
      facts: factsOf([
        ['1M', 1],
        ['1w', -1],
        ['1d', -1],
      ]),
    })
  );
  assert.deepEqual(got, [{ k: 'trend', text: '各周期方向不一致：月线偏多，周线、日线偏空' }]);
  assert.deepEqual(
    keys({
      facts: factsOf([
        ['1M', 1],
        ['1w', 0],
        ['1d', 1],
      ]),
    }),
    []
  );
  assert.deepEqual(
    keys({
      facts: factsOf([
        ['1M', 1, false],
        ['1w', null],
        ['1d', -1],
      ]),
    }),
    []
  );
});

test('watchPoints：离关键价位不到 0.5 个 ATR 才提，用原始价格算（不用取过整的距离）', () => {
  const lv = price => ({ price, tfs: ['1d'], touch: 2, atr: +(Math.abs(price - 3500) / 100).toFixed(1) });
  assert.match(
    plain(watchPoints({ now: T0, facts: factsOf([], { support: lv(3454) }) }))[0].text,
    /离支撑 3454\.00 很近/
  );
  assert.deepEqual(keys({ facts: factsOf([], { support: lv(3450), resistance: lv(3551) }) }), []);
  assert.deepEqual(keys({ facts: factsOf([], { support: lv(3460), resistance: lv(3540) }) }), ['near', 'near']);
  /* K线不够、没有 ATR 时不提 */
  assert.deepEqual(keys({ facts: factsOf([], { atr: null, support: lv(3499) }) }), []);
});

test('watchPoints：24 小时内的事件，过去的和更远的不算，同名的只写一次', () => {
  const at = (h, name) => ({ ts: T0 + h * 36e5, name });
  const got = plain(
    watchPoints({
      now: T0,
      facts: factsOf([]),
      events: [at(-1, '旧的'), at(2, '非农'), at(2, '非农'), at(24, 'CPI'), at(25, 'FOMC')],
    })
  );
  assert.deepEqual(got, [{ k: 'event', text: '24 小时内要公布：非农、CPI' }]);
});

test('watchPoints：波动高于 80% 的时候才提；正好 80%、比的根数太少不提', () => {
  const v = (below, n) => ({ atr: 100, n, below, pct: Math.round((below / n) * 100), full: true, days: 365, from: 0 });
  assert.match(
    plain(watchPoints({ now: T0, facts: factsOf([]), vol: v(82, 100) }))[0].text,
    /^波动比平常大：日线 ATR 100\.00，过去一年里比 82% 的时候大$/
  );
  assert.deepEqual(keys({ facts: factsOf([]), vol: v(80, 100) }), []);
  assert.deepEqual(keys({ facts: factsOf([]), vol: v(19, 19) }), []);
  assert.deepEqual(keys({ facts: factsOf([]), vol: null }), []);
});

test('watchPoints：真的分析结果直接传得进去，不带买卖用语', () => {
  for (const tf of TFS) {
    const a = analyzeCandles(tf, all),
      { facts } = describeState({ ...a, name: '黄金 GC' }),
      vol = get('volState')(get('closed')(tf, all[tf]));
    for (const p of watchPoints({ facts, vol, now: NOW, events: [{ ts: NOW + 36e5, name: '非农' }] }))
      assert.doesNotMatch(p.text, /做多|做空|买入|卖出|建议|入场|止损|目标|评分|看涨|看跌/, tf);
  }
});

/* entryCheck：条件单的三项（趋势、位置、K线信号）。只把 analyzeMTF 和 scenarios 的结果排成三项，不加新的判断 */
const entryCheck = get('entryCheck'),
  ENTRY_NEAR = get('ENTRY_NEAR');
test('entryCheck：三项各是 ok / wait / no，n 是 ok 的个数；和 analyzeMTF 的方向、情景的触发对得上', () => {
  for (const sym of ['GC', 'AAPL', 'EURUSD'])
    for (const tf of ['1h', '4h', '1d']) {
      const a = analyzeCandles(tf, demoAll({ sym, base: sym == 'EURUSD' ? 1.08 : 2650 })),
        e = entryCheck(a),
        { trend, place, candle } = e.steps,
        want = a.m.conf ? 0 : a.m.want || 0;
      assert.equal(e.want, want);
      assert.equal(trend.ok, want ? 'ok' : 'no');
      for (const s of [trend, place, candle]) assert.ok(['ok', 'wait', 'no'].includes(s.ok));
      assert.equal(e.n, [trend, place, candle].filter(s => s.ok == 'ok').length);
      if (!want) {
        assert.equal(place.ok, 'no');
        assert.equal(candle.ok, 'no');
        assert.equal(e.plan, null);
      }
      if (candle.ok == 'ok') {
        const g = candle.trig;
        assert.equal(g.dir, want);
        assert.equal(g.state, '已触发');
        assert.equal(place.ok, 'ok'); // 触发在价位上，位置一定算满足
        assert.ok(a.m.sc.some(c => c.trigs.includes(g) && c.lv.p === place.lv.price));
        assert.deepEqual(plain(e.plan), plain({ entry: g.entry, stop: g.stop, tgt: g.tgt, rr: g.rr, ts: g.ts }));
      } else assert.equal(e.plan, null);
      if (place.ok == 'wait') {
        assert.ok(Math.abs(place.lv.price - a.px) / a.m.t.a.a > ENTRY_NEAR);
        assert.equal(candle.ok, 'no'); // 价位没到，不看K线
      }
      if (place.lv && want)
        assert.ok(want > 0 ? place.lv.price <= a.px || candle.ok == 'ok' : place.lv.price > a.px || candle.ok == 'ok');
    }
});
test('entryCheck：大周期冲突或没有方向时三项都不看；K线不够时返回 null', () => {
  const a = analyzeCandles('1d', all);
  for (const m of [
    { ...a.m, conf: 1 },
    { ...a.m, conf: 0, want: 0 },
  ]) {
    const e = entryCheck({ ...a, m });
    assert.equal(e.n, 0);
    assert.deepEqual(
      Object.values(e.steps).map(s => s.ok),
      ['no', 'no', 'no']
    );
    assert.equal(e.plan, null);
  }
  assert.equal(entryCheck({ tf: '1d', m: null, px: 1 }), null);
});
test('entryCheck：本周期自己的方向和大周期相反时标 against，不影响满足几项', () => {
  const a = analyzeCandles('1d', all),
    go = (want, bias, ok = 1, conf = 0) =>
      entryCheck({ ...a, m: { ...a.m, conf, want, sc: [], t: { ...a.m.t, bias, ok } } });
  assert.equal(go(1, -1).steps.trend.against, true);
  assert.equal(go(-1, 1).steps.trend.against, true);
  assert.equal(go(1, 1).steps.trend.against, false);
  assert.equal(go(1, 0).steps.trend.against, false); // 震荡不算相反
  assert.equal(go(0, -1).steps.trend.against, false); // 大周期没方向
  assert.equal(go(1, -1, 1, 1).steps.trend.against, false); // 冲突时本来就不看
  assert.equal(go(1, -1, 0).steps.trend.against, false); // K线不足
  assert.equal(go(1, -1).n, go(1, 1).n);
});
test('entryCheck：价位离得远是 wait，回到 ENTRY_NEAR 个 ATR 以内、还没有触发K线时位置 ok、K线 wait', () => {
  const a = analyzeCandles('1d', all),
    x = a.m.t.a.a,
    m = { ...a.m, conf: 0, want: 1, sc: [] },
    sup = a.m.L.filter(l => isKey(l, '1d') && l.p <= a.px).sort((u, v) => v.p - u.p)[0];
  assert.ok(sup);
  const nearE = entryCheck({ tf: '1d', m, px: sup.p + x * 0.3 }),
    farE = entryCheck({ tf: '1d', m, px: sup.p + x * 0.3 + 1e-9 + x * 0.31 });
  assert.equal(nearE.steps.place.lv.price, sup.p);
  assert.deepEqual([nearE.steps.place.ok, nearE.steps.candle.ok, nearE.n], ['ok', 'wait', 2]);
  if (farE.steps.place.lv.price === sup.p)
    assert.deepEqual([farE.steps.place.ok, farE.steps.candle.ok, farE.n], ['wait', 'no', 1]);
});

test('tfLine：几个周期方向一致、相反、有震荡、都震荡、K线不足时各说什么；不出现进场建议', () => {
  const f = get('tfLine'),
    mk = (...b) => ['1d', '4h', '1h'].map((tf, i) => ({ tf, bias: b[i], ok: b[i] != null }));
  assert.equal(f(mk(1, 1, 1)), '方向一致：日线、4 小时、1 小时都偏多');
  assert.equal(f(mk(-1, -1, -1)), '方向一致：日线、4 小时、1 小时都偏空');
  assert.equal(f(mk(-1, 1, 1)), '方向不一致：日线偏空，4 小时、1 小时偏多');
  assert.equal(f(mk(1, 0, -1)), '方向不一致：日线偏多，4 小时震荡，1 小时偏空');
  assert.equal(f(mk(0, 1, 1)), '还没完全一致：日线震荡，4 小时、1 小时偏多');
  assert.equal(f(mk(0, 0, 0)), '日线、4 小时、1 小时都在震荡，没有明确方向');
  assert.equal(f(mk(1, 1, null)), '方向一致：日线、4 小时都偏多（1 小时K线不足，没算进来）');
  assert.equal(f(mk(1, null, null)), '');
});
