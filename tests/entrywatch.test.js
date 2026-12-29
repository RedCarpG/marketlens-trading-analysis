// 入场条件凑齐的提醒：entryAlerts / entryText（页面和代理共用）的去重和句子；代理的入场条件看守（server/entrywatch.js）
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createEntryWatch } = require('../server/entrywatch');
const { loadCore } = require('./load-core');

const plain = v => JSON.parse(JSON.stringify(v));
const NOW = Date.UTC(2026, 9, 23, 13, 7, 0),
  MIN = 60e3,
  POLL = 5 * MIN;
const get = loadCore(NOW);
const [TFS, nxt, demoAll, entryCheck, analyzeCandles, entryAlerts, entryText] = [
  'TFS',
  'nxt',
  'demoAll',
  'entryCheck',
  'analyzeCandles',
  'entryAlerts',
  'entryText',
].map(get);
const all = demoAll({ sym: 'GC', base: 2650 });

/* 造一个 entryCheck 样子的结果：n 项满足，触发K线的时间 ts */
const res = (n, ts, dir = 1) => ({
  want: dir,
  n,
  steps: {
    trend: { ok: 'ok' },
    place: { ok: 'ok', lv: { price: 100 } },
    candle: n == 3 ? { ok: 'ok', trig: { dir, ts, ago: 0, shape: '长下影' } } : { ok: 'wait', trig: null },
  },
  plan: n == 3 ? { entry: 101, stop: 99, tgt: 105, rr: 2 } : null,
});

test('entryAlerts：第一次见到只记下；新的触发且三项满足才提醒；同一根触发K线掉了又凑齐不重复；各周期分开', () => {
  const st = {},
    at = es => plain(entryAlerts(es, st).map(h => [h.T, h.e.steps.candle.trig.ts]));
  assert.deepEqual(at({ '4h': res(3, 1), '1h': res(2), '1d': null }), []); // 打开时已经凑齐的：不提醒
  assert.deepEqual(at({ '4h': res(3, 1), '1h': res(2) }), []);
  assert.deepEqual(at({ '4h': res(3, 1), '1h': res(3, 5) }), [['1h', 5]]);
  assert.deepEqual(at({ '4h': res(2), '1h': res(2) }), []);
  assert.deepEqual(at({ '4h': res(3, 1), '1h': res(3, 5) }), []); // 同一根又凑齐
  assert.deepEqual(at({ '4h': res(3, 9), '1h': res(3, 5, -1) }), [
    ['4h', 9],
    ['1h', 5],
  ]); // 新的一根；反方向算另一次
  assert.deepEqual(at({ '1d': res(3, 7) }), []); // 日线的数后来才有：也先记下
});

test('entryText：写清周期、方向、三项各是什么；说明只是条件凑齐，不叫人买卖', () => {
  const s = plain(entryText({ T: '4h', e: res(3, 1) }, { sym: 'GOLD', name: '黄金 GOLD' }));
  assert.match(s.text, /^GOLD 4 小时 做多的三项条件都满足了：大周期偏多，回到支撑 100\.00，刚收出长下影/);
  assert.match(s.text, /入场参考 101\.00 \/ 止损 99\.00 \/ 目标 105\.00（1:2\.0）/);
  assert.match(s.say, /^黄金 GOLD 4 小时上，做多的三项条件都满足了/);
  assert.match(plain(entryText({ T: '1h', e: res(3, 1, -1) }, { sym: 'X', name: 'X' })).text, /做空.*偏空.*阻力/);
  for (const t of [s.text, s.say]) {
    assert.match(t, /只是条件凑齐/);
    assert.doesNotMatch(t, /可以买|可以卖|该买|该卖|建议做|机会|抓紧/);
  }
  assert.ok([...s.say].length <= 200); // 她的气泡截到 200 字
});

/* 在模拟行情里往回找一个时刻：1 小时上三项凑齐、前一根还没有（用真的规则，不造结果） */
const upto = t => Object.fromEntries(TFS.map(k => [k, all[k].filter(b => nxt(k, b.timestamp) <= t)]));
const n1 = t => {
  const a = analyzeCandles('1h', upto(t));
  return entryCheck(a);
};
const hit = (() => {
  for (let i = all['1h'].length - 2; i > 200; i--) {
    const t = nxt('1h', all['1h'][i].timestamp),
      e = n1(t);
    if (e && e.n == 3 && e.steps.candle.trig.ago == 0 && n1(t - 36e5).n < 3) return { t, e };
  }
})();

function rig({ file, running = true, ok = true, clock }) {
  const said = [],
    calls = [],
    box = { running, ok };
  const w = createEntryWatch({
    list: [{ name: '黄金 GC', src: 'yahoo', symbol: 'GC=F', dp: 2 }],
    candles: async (src, s, tf, n) => (calls.push([tf, n]), box.bars ? box.bars(tf) : upto(clock.t)[tf]),
    cirra: {
      status: async () => ({ running: box.running }),
      send: async b => (said.push(b), box.ok ? { ok: true } : { ok: false, reason: '忙' }),
    },
    file,
    pollMs: POLL,
    get: loadCore(NOW),
    now: () => clock.t,
    warn: () => {},
  });
  return { w, said, calls, box };
}
const tmp = () => path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'entry-')), 'entrywatch.json');
const h1 = said => said.filter(b => / 1 小时上/.test(b.text));

test('看守：默认不说、不取数；Cirra 没开时不取数', async () => {
  const clock = { t: NOW },
    a = rig({ file: tmp(), clock });
  await a.w.tick();
  assert.deepEqual([a.calls, a.said], [[], []]);
  a.w.setPrefs({ en: 1 });
  a.box.running = false;
  await a.w.tick();
  assert.deepEqual([a.calls, a.said], [[], []]);
});

test('看守：凑齐时说一次，和 entryCheck 对得上；不重复，重启也不重复；取的根数和页面一样', async () => {
  assert.ok(hit, '模拟行情里应该找得到一次凑齐');
  const file = tmp(),
    settle = 16 * MIN, // 没有下一根时，走完 15 分钟以后才算数
    clock = { t: hit.t - 36e5 + settle },
    a = rig({ file, clock });
  a.w.setPrefs({ en: 1 });
  await a.w.tick();
  assert.equal(h1(a.said).length, 0);
  assert.ok(a.calls.every(c => c[1] == 8000) && !a.calls.some(c => c[0] == '15m'));
  clock.t = hit.t + 5 * MIN; // 刚收盘、后面还没有新的一根：先不算
  await a.w.tick();
  assert.equal(h1(a.said).length, 0);
  clock.t = hit.t + settle;
  await a.w.tick();
  assert.equal(h1(a.said).length, 1);
  assert.equal(a.said[0].kind, 'en');
  assert.ok(h1(a.said)[0].text.includes(hit.e.steps.place.lv.price.toFixed(2)));
  clock.t += POLL;
  await a.w.tick();
  assert.equal(h1(a.said).length, 1);
  assert.equal(a.w.status().last.ok, true);
  const b = rig({ file, clock });
  assert.equal(b.w.status().prefs.en, 1);
  await b.w.tick();
  assert.equal(h1(b.said).length, 0);
});

test('看守：打开开关时已经凑齐的不说；没说出去的下一轮再试；取不到大周期时这轮不看', async () => {
  const clock = { t: hit.t + 16 * MIN },
    a = rig({ file: tmp(), clock });
  a.w.setPrefs({ en: 1 });
  await a.w.tick();
  assert.equal(h1(a.said).length, 0);
  clock.t = hit.t - 36e5 + 16 * MIN;
  const b = rig({ file: tmp(), clock, ok: false });
  b.w.setPrefs({ en: 1 });
  await b.w.tick();
  clock.t = hit.t + 16 * MIN;
  await b.w.tick();
  assert.equal(h1(b.said).length, 1);
  b.box.ok = true;
  clock.t += POLL;
  await b.w.tick();
  assert.equal(h1(b.said).length, 2);
  clock.t += POLL;
  await b.w.tick();
  assert.equal(h1(b.said).length, 2);
  const c = rig({ file: tmp(), clock });
  c.box.bars = tf => (tf == '1w' ? [] : upto(clock.t)[tf]);
  c.w.setPrefs({ en: 1 });
  await c.w.tick();
  assert.match(c.w.status().err, /1w 没有K线/);
  assert.equal(c.said.length, 0);
});
