// 几条常见的“趋势 + K线”入场规则，哪条比同方向随便入场好。规则、出场、判断标准在看结果之前写在 docs/BACKTEST.md 第 21 节。
//   node tools/rule-study.js --data var/entry-study/out             只看前一段（挑规则用）
//   node tools/rule-study.js --data var/entry-study/out --final A/4h,B/1d   最后检验：只对过了前一段的规则跑一次
const fs = require('fs');
const path = require('path');
const { loadCore } = require('../core/load');
const { walk } = require('./entry-study');
const get = loadCore();
const [btSim, btCount, BT_COSTS] = ['btSim', 'btCount', 'BT_COSTS'].map(get);

const UP = { '1h': '1d', '4h': '1d', '1d': '1w' }; // 大周期方向看哪个周期
const EXITS = { trail: { tgtR: 0, trail: 3, hold: 100 }, fixed: { tgtR: 2, hold: 50 } };
const DRAWS = 20;
/* 量偏差用的随机行情每份至少四年：对照在同一年里挑，行情不满一年时窗口变窄，偏差会量大（1h 用 4000 根时是 −0.06，四年时是 −0.03） */
const BIAS_N = { '1d': 4000, '4h': 8766, '1h': 35064 };
const rng = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const avg = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : NaN);
function ema(v, n) {
  const k = 2 / (n + 1),
    o = [v[0]];
  for (let i = 1; i < v.length; i++) o.push(v[i] * k + o[i - 1] * (1 - k));
  return o;
}
function atr(B, n = 14) {
  const o = [B[0].high - B[0].low];
  for (let i = 1; i < B.length; i++) {
    const p = B[i - 1].close,
      tr = Math.max(B[i].high, p) - Math.min(B[i].low, p);
    o.push(o[i - 1] + (tr - o[i - 1]) / Math.min(n, i + 1));
  }
  return o;
}
const dirs = B => {
  const c = B.map(b => b.close),
    a = ema(c, 20),
    b = ema(c, 50);
  return { e20: a, d: c.map((_, i) => (i < 60 ? 0 : Math.sign(a[i] - b[i]))) };
};

/* 每根收盘时：趋势方向 d（本周期和大周期的 EMA20/50 同向才算），和各规则在这根有没有触发。只用当时已收盘的K线 */
function signals(all, tf) {
  const B = all[tf],
    H = all[UP[tf]],
    x = atr(B),
    { e20, d: own } = dirs(B),
    big = dirs(H).d;
  const out = [];
  for (let i = 60; i < B.length; i++) {
    const m = btCount(H, UP[tf], get('nxt')(tf, B[i].timestamp)),
      d = m && big[m - 1] === own[i] ? own[i] : 0,
      s = { i, ts: B[i].timestamp, d, atr: x[i], r: {} };
    out.push(s);
    if (!d) continue;
    /* 做空时上下翻过来看，规则只写做多的样子 */
    const k = j => {
        const b = B[j];
        return d > 0
          ? { o: b.open, h: b.high, l: b.low, c: b.close }
          : { o: -b.open, h: -b.low, l: -b.high, c: -b.close };
      },
      c = k(i),
      p = k(i - 1),
      pp = k(i - 2),
      ma = e20[i] * d,
      rg = c.h - c.l || 1e-9,
      hh = n => Math.max(...Array.from({ length: n }, (_, q) => k(i - 1 - q).h)),
      low5 = Math.min(...[1, 2, 3, 4, 5].map(q => k(i - q).l)),
      engulf = p.c < p.o && c.c > c.o && c.c >= p.o && c.o <= p.c,
      hammer = Math.min(c.o, c.c) - c.l >= 2 * Math.abs(c.c - c.o) && c.h - Math.max(c.o, c.c) <= rg / 3;
    s.r = {
      T: true,
      A: c.c > hh(20),
      B: c.l <= ma && c.c > ma && c.c > c.o && c.c >= c.h - rg / 3,
      C: (engulf || hammer) && Math.min(c.l, p.l) <= low5 && c.c < hh(20) - x[i],
      D: p.h < pp.h && p.l > pp.l && c.c > pp.h,
      E: k(i - 1).c < k(i - 2).c && k(i - 2).c < k(i - 3).c && k(i - 3).c < k(i - 4).c && c.c > p.h,
    };
  }
  return { B, S: out };
}
const RULES = {
  T: '只看趋势，空仓就进',
  A: '突破前 20 根最高',
  B: '回踩 EMA20 收阳',
  C: '回调低点的吞没或锤子线',
  D: '内包线向趋势方向突破',
  E: '连跌三根后收过前高',
};

/* 一条规则的成交：同一时间只拿一笔；止损 2 ATR；对照 = 同一年、同方向的K线随便挑（规则 T 的对照不要求趋势满足） */
function trade(sg, rule, exit, cost, from, to) {
  const { B, S } = sg,
    o = { maxHold: 100, spread: 0, fee: 0, ...cost, exit },
    sim = (i, d, a) =>
      btSim(B, { i, dir: d, entry: B[i].close, stop: B[i].close - d * 2 * a, tgt: NaN, atr: a }, o),
    yr = t => new Date(t).getUTCFullYear(),
    /* 出场要落在这一段里：靠近段尾、结果会用到后一段行情的不要 */
    endI = B.findIndex(b => b.timestamp >= to),
    lastI = endI < 0 ? B.length : endI,
    U = S.filter(s => s.ts >= from && s.i + exit.hold < lastI),
    pool = new Map(),
    R = rng(11),
    out = [];
  for (const s of U)
    for (const d of rule === 'T' ? [1, -1] : [s.d]) {
      const k = yr(s.ts) + '|' + d;
      if (d) pool.has(k) ? pool.get(k).push(s) : pool.set(k, [s]);
    }
  let free = -1;
  for (const s of U) {
    if (s.i <= free || !s.d || !s.r[rule]) continue;
    const r = sim(s.i, s.d, s.atr);
    if (r.R == null) continue;
    free = r.exitI;
    const P = pool.get(yr(s.ts) + '|' + s.d),
      z = Array.from({ length: DRAWS }, () => P[Math.floor(R() * P.length)]).map(q => sim(q.i, s.d, q.atr).R);
    out.push({ ts: s.ts, d: s.d, net: r.R, vs: r.R - avg(z.filter(v => v != null)) });
  }
  return out;
}

/* 成块重抽（1d 按季度，其余按月）；groups 是各品种的成交，先各自取平均再对品种取平均，不让次数多的品种说了算 */
function boot(groups, f, tf, q = 0.025, n = 4000) {
  const R = rng(7),
    g = groups.map(rows => {
      const m = new Map();
      for (const r of rows) {
        const t = new Date(r.ts),
          k = t.getUTCFullYear() * 12 + (tf === '1d' ? Math.floor(t.getUTCMonth() / 3) * 3 : t.getUTCMonth()),
          a = m.get(k) || [0, 0];
        a[0] += r[f];
        a[1]++;
        m.set(k, a);
      }
      return [...m.values()];
    }),
    one = pick =>
      avg(
        g.map(bs => {
          let s = 0,
            c = 0;
          for (let i = 0; i < bs.length; i++) {
            const b = pick ? bs[Math.floor(R() * bs.length)] : bs[i];
            s += b[0];
            c += b[1];
          }
          return s / c;
        })
      ),
    v = Array.from({ length: n }, () => one(1)).sort((a, b) => a - b);
  return { mean: one(0), lo: v[Math.floor(n * q)], hi: v[Math.ceil(n * (1 - q)) - 1] };
}
function load(dir) {
  const all = {};
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')))
    all[f.slice(0, -5)] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).bars.map(
      ([timestamp, open, high, low, close, volume]) => ({ timestamp, open, high, low, close, volume })
    );
  return all;
}
/* 每个品种分两段：前段挑规则，后段留着。黄金 4h、1h 的行情本来就是断开的两段 */
const D = s => Date.parse(s + 'T00:00:00Z');
const PARTS = {
  dev: { gold: { '1d': ['gc', 0, D('2016-07-01')], '4h': ['xau', 0, D('2013-05-01')], '1h': ['xau', 0, D('2013-05-01')] }, btc: ['btc', 0, D('2023-04-01')] },
  hold: { gold: { '1d': ['gc', D('2016-07-01'), Infinity], '4h': ['gc', 0, Infinity], '1h': ['gc', 0, Infinity] }, btc: ['btc', D('2023-04-01'), Infinity] },
};
const f2 = v => (v >= 0 ? '+' : '') + v.toFixed(2),
  ci = b => `${f2(b.mean)} [${f2(b.lo)}, ${f2(b.hi)}]`;

/* 没有规律的随机行情上，这个比法自己偏多少（每条规则、每种出场） */
function bias(tf, seeds, n) {
  const o = {};
  for (let s = 1; s <= seeds; s++) {
    const sg = signals(walk(s, tf, n), tf);
    for (const r in RULES)
      for (const e in EXITS) {
        const t = trade(sg, r, EXITS[e], {}, 0, Infinity);
        if (t.length) (o[r + e] ||= []).push(avg(t.map(v => v.vs)));
      }
  }
  return Object.fromEntries(Object.entries(o).map(([k, v]) => [k, avg(v)]));
}

function main() {
  const arg = (k, d) => (process.argv.includes('--' + k) ? process.argv[process.argv.indexOf('--' + k) + 1] : d),
    root = arg('data'),
    fin = arg('final'),
    want = fin && fin.split(','),
    part = PARTS[fin ? 'hold' : 'dev'],
    /* 最后检验按入选的条数收紧：单边 5% 再除以条数 */
    q = fin ? 0.05 / want.length : 0.025,
    sets = {};
  for (const n of ['gc', 'xau', 'btc']) sets[n] = load(path.join(root, n));
  console.log(fin ? `最后检验（后段），${want.length} 条，区间下沿按单边 ${(q * 100).toFixed(2)}%` : '前段');
  for (const tf of ['1d', '4h', '1h']) {
    if (want && !want.some(w => w.endsWith('/' + tf))) continue;
    const b0 = bias(tf, +arg('seeds', 48), BIAS_N[tf]),
      A = [
        ['黄金', part.gold[tf], BT_COSTS.gold],
        ['比特币', part.btc, BT_COSTS.btc],
      ].map(([name, [k, from, to], cost]) => ({ name, sg: signals(sets[k], tf), from, to, cost }));
    for (const r in RULES) {
      if (want && !want.includes(r + '/' + tf)) continue;
      for (const e in EXITS) {
        const t = A.map(a => trade(a.sg, r, EXITS[e], a.cost, a.from, a.to)),
          bi = b0[r + e],
          vs = boot(t, 'vs', tf, q),
          net = boot(t, 'net', tf, q),
          each = t.map(x => avg(x.map(v => v.vs)) - bi),
          ok = t.every(x => x.length >= 30) && vs.lo - bi > 0 && net.mean > 0 && each.every(v => v > 0);
        console.log(
          `${tf} ${r} ${RULES[r]} · ${e} | 次数 ${t.map(x => x.length).join('/')} | 盈利 ${t.map(x => ((x.filter(v => v.net > 0).length / x.length) * 100).toFixed(0) + '%').join('/')} | 净R ${ci(net)}（${t.map(x => f2(avg(x.map(v => v.net)))).join('/')}） | 减随便入场 ${ci({ mean: vs.mean - bi, lo: vs.lo - bi, hi: vs.hi - bi })}（${each.map(f2).join('/')}） 偏差已扣 ${f2(bi)}${e === 'trail' && ok ? '  << 过线' : ''}`
        );
      }
    }
  }
}
if (require.main === module) main();
module.exports = { signals, trade, boot, RULES, EXITS };
