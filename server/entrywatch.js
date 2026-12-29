'use strict';
/* 入场条件看守：页面关着时，代理自己看条件单的三项（趋势、位置、K线信号）凑齐没有，凑齐了交给 Cirra 说一声（SPEC 3.3.25）。
   - 判断就是页面条件单那一份（core/summary.js 的 entryCheck），去重和句子也和页面共用（core/alertrules.js 的 entryAlerts / entryText）。
     取的K线根数也和页面一样（web/js/data.js），不然挑出来的价位会不同。
   - 说不说是它自己的开关 { en }，存在状态文件里，在页面预警页的“页面关着也说”里勾（POST /api/cirra/prefs）。默认不说，也不取数。
   - Cirra 没开时不取数。
   - 同一次触发只说一次，说过的存在文件里，重启不重复；刚打开开关时已经凑齐的只记下、不说。
     代理或她关过一阵再开：这期间新凑齐、现在仍然满足的会说（说的是现在的情况，不是补说）。 */
const fs = require('fs');
const path = require('path');
const { loadCore } = require('../core/load');
const { KIND } = require('./cirra');

const TFS_ON = ['1d', '4h', '1h'],
  NEED = { etoro: 3000, yahoo: 8000 },
  /* 取数有几分钟缓存：最后一根刚走完时，拿到的可能还是它收盘前的数。走完不到这么久、后面又没有新的一根时先不算它 */
  SETTLE = 15 * 60e3;

function createEntryWatch({ list, candles, cirra, file, pollMs = 300e3, get = loadCore(), now = () => Date.now(), warn = console.warn }) {
  const [TFS, nxt, ctx, analyzeMTF, entryCheck, entryAlerts, entryKey, entryText] = ['TFS', 'nxt', 'ctx', 'analyzeMTF', 'entryCheck', 'entryAlerts', 'entryKey', 'entryText'].map(get);
  let state = { prefs: { en: 0 }, seen: {}, last: null },
    busy = false,
    timer = null;
  const mem = {}; // 品种 → { 周期: { bars, C } }，大周期只在走到下一根时重取
  try {
    const j = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (j && typeof j == 'object')
      state = { prefs: { en: j.prefs && j.prefs.en ? 1 : 0 }, seen: j.seen && typeof j.seen == 'object' ? j.seen : {}, last: j.last && typeof j.last == 'object' ? j.last : null };
  } catch { /* 第一次运行，或文件坏了：从空的开始（不说，等你在页面上勾） */ }
  const save = () => {
    try {
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + '.tmp', JSON.stringify(state));
      fs.renameSync(file + '.tmp', file);
    } catch (e) { warn(`[entry] 存状态失败：${e.message}`); }
  };
  async function one(w) {
    const key = `${w.src}|${w.symbol}`, M = (mem[key] = mem[key] || {}), C = {};
    let px = null;
    /* 1 小时起的每个周期都要：大周期定方向和价位。少一个大周期方向就可能不同，所以取不到就这轮不看 */
    for (const k of TFS.slice(TFS.indexOf('1h'))) {
      const t = now(), c = M[k];
      if (k === '1h' || !c || c.wait || t >= c.until) {
        const raw = await candles(w.src, w.symbol, k, NEED[w.src]);
        if (!raw.length) throw new Error(`${k} 没有K线`);
        const end = nxt(k, raw[raw.length - 1].timestamp), wait = t >= end && t - end < SETTLE;
        if (k === '1h') px = raw[raw.length - 1].close;
        M[k] = { C: ctx(k, wait ? raw.slice(0, -1) : raw), until: end, wait };
      }
      C[k] = M[k].C;
    }
    const es = {};
    for (const T of TFS_ON) es[T] = entryCheck({ tf: T, m: analyzeMTF(T, C, px), px });
    const seen = (state.seen[key] = state.seen[key] || {});
    for (const h of entryAlerts(es, seen)) {
      const s = entryText(h, { sym: w.symbol, name: w.name, dp: w.dp }),
        r = await cirra.send({ text: s.say, emotion: KIND[s.ck], kind: s.ck });
      state.last = { t: now(), text: s.say, ok: !!r.ok, ...(r.ok ? {} : { reason: r.reason }) };
      if (!r.ok) {
        /* 没说出去：不算说过，下一轮还满足就再试 */
        const k = entryKey(h.e.steps.candle.trig);
        seen[h.T] = seen[h.T].filter(x => x !== k);
        warn(`[entry] 没说出去：${r.reason}`);
      }
    }
  }
  async function tick() {
    if (busy || !list.length || !state.prefs.en) return;
    busy = true;
    try {
      if (!(await cirra.status()).running) return;
      for (const w of list) {
        try {
          await one(w);
          w.err = null;
        } catch (e) {
          if (w.err !== e.message) warn(`[entry] ${w.symbol}：${e.message}`); // 同样的错只记一次
          w.err = e.message;
        }
      }
      save();
    } finally { busy = false; }
  }
  return {
    tick,
    setPrefs(p) {
      const en = p && p.en ? 1 : 0;
      if (en && !state.prefs.en) state.seen = {}; // 刚打开：重新建立基准，不然一打开就响
      state.prefs = { en };
      save();
      return this.status();
    },
    /* 给页面看：看哪些品种和周期、开没开、上一条说了什么 */
    status: () => ({ on: list.length > 0, list: list.map(({ name, src, symbol }) => ({ name, src, symbol })), tfs: TFS_ON, prefs: { ...state.prefs }, last: state.last, err: (list.find(w => w.err) || {}).err || null }),
    start(first = 20e3) {
      if (!list.length || timer) return;
      const loop = () => { timer = setTimeout(() => tick().finally(loop), pollMs); timer.unref(); };
      timer = setTimeout(() => tick().finally(loop), first);
      timer.unref();
    },
    stop() { clearTimeout(timer); timer = null; },
  };
}

module.exports = { createEntryWatch };
