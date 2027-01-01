// 波动范围的预估准不准：几把尺子在同一批行情上比。做法和标准在看结果之前写在 docs/BACKTEST.md 第 23 节。
//   node tools/range-study.js --dev var/entry-study/out --gc1d var/entry-study/out/gc/1d.json     拟合权重、挑尺子（只读前段）
//   node tools/range-study.js --final harS --data var/exit-study/data                             验证，只跑一次
const fs = require('fs');
const path = require('path');
const { loadCore } = require('../core/load');
const get = loadCore();
const [rgScale, rgReach, rgSlot, rgQ, rgNext, RG_W, RG_CAL] = ['rgScale', 'rgReach', 'rgSlot', 'rgQ', 'rgNext', 'RG_W', 'RG_CAL'].map(get);
const TFS = ['1d', '4h', '1h'],
  HS = [1, 5],
  KINDS = ['atr', 'ew', 'har', 'atrS', 'harS'],
  QS = [0.5, 0.8],
  WARM = 700;
const avg = a => a.reduce((s, v) => s + v, 0) / a.length;
const pin = (q, y, v) => (y > v ? q * (y - v) : (1 - q) * (v - y));
const load = (f, to = Infinity) => {
  const j = JSON.parse(fs.readFileSync(f, 'utf8'));
  return (j.bars ? j.bars.map(([timestamp, open, high, low, close]) => ({ timestamp, open, high, low, close })) : j).filter(b => b.timestamp < to && b.high >= b.low && b.low > 0);
};
/* 有序数组：插入、删除，滚动取分位数用 */
const pos = (a, v) => {
  let lo = 0,
    hi = a.length;
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    a[m] < v ? (lo = m + 1) : (hi = m);
  }
  return lo;
};
/* 逐根：只用当时已经走完的结果定倍数。返回每次的 {ts, y, v:[一半, 八成]}，都除以当时价格 */
function run(b, tf, h, kind, W = RG_W, warm = WARM) {
  const { sig } = rgScale(b, tf, kind, W),
    z = [],
    win = [],
    out = [];
  for (let i = 150; i + h < b.length; i++) {
    const s = sig(i, h),
      j = i - h; // 到这一根收盘为止，刚走完的那一次
    if (j >= 150) {
      const r = z[j - 150];
      win.splice(pos(win, r), 0, r);
      if (j - 150 >= RG_CAL) win.splice(pos(win, z[j - 150 - RG_CAL]), 1);
    }
    const y = rgReach(b, i, h);
    z.push(y / s);
    if (i >= warm) out.push({ i, ts: b[i].timestamp, y: y / b[i].close, v: QS.map(q => (rgQ(win, q) * s) / b[i].close), s: s / b[i].close });
  }
  return out;
}
/* 权重：下一根波幅（去掉时段）对三种平均的最小二乘，都取对数、都相对 100 根平均 */
function fit(sets) {
  const A = Array.from({ length: 4 }, () => Array(5).fill(0));
  for (const { b, tf, kind } of sets) {
    const { u, mean } = rgScale(b, tf, kind),
      w = 1 / b.length; // 各份行情权重一样
    for (let i = 200; i + 1 < b.length; i++) {
      const L = mean(i, 100),
        q = k => Math.log(Math.max(mean(i, k), L * 0.05) / L),
        x = [1, q(1), q(5), q(22), Math.log(Math.max(u[i + 1], L * 0.05) / L)];
      for (let r = 0; r < 4; r++) for (let c = 0; c < 5; c++) A[r][c] += w * x[r] * x[c];
    }
  }
  for (let p = 0; p < 4; p++)
    for (let r = 0; r < 4; r++)
      if (r != p) {
        const k = A[r][p] / A[p][p];
        for (let c = p; c < 5; c++) A[r][c] -= k * A[p][c];
      }
  return A.map((r, i) => +(r[4] / r[i]).toFixed(3));
}
const loss = (o, k) => avg(o.map(r => pin(QS[k], r.y, r.v[k])));
const cover = o => o.filter(r => r.y <= r.v[1]).length / o.length;
const pct = v => (v * 100).toFixed(1) + '%';

function dev(dir, gc1d) {
  const btc = tf => load(path.join(dir, 'btc', tf + '.json'), Date.UTC(2023, 3, 1)),
    xau = tf => load(path.join(dir, 'xau', tf + '.json'), Date.UTC(2013, 4, 1)),
    D = { '1d': { 黄金: load(gc1d, Date.UTC(2016, 6, 1)), 比特币: btc('1d') }, '4h': { 黄金: xau('4h'), 比特币: btc('4h') }, '1h': { 黄金: xau('1h'), 比特币: btc('1h') } },
    sets = kind => TFS.flatMap(tf => Object.values(D[tf]).map(b => ({ b, tf, kind }))),
    W = { har: fit(sets('har')), harS: fit(sets('harS')) };
  console.log('权重', JSON.stringify(W));
  for (const tf of TFS) console.log(' 各周期单独拟合（只看稳不稳）', tf, JSON.stringify(fit(sets('harS').filter(s => s.tf == tf))));
  const tot = {};
  for (const tf of TFS)
    for (const h of HS)
      for (const [s, b] of Object.entries(D[tf])) {
        const base = run(b, tf, h, 'atr'),
          row = KINDS.map(k => {
            const o = k == 'atr' ? base : run(b, tf, h, k, W[k] || RG_W),
              d = [0, 1].map(q => loss(o, q) / loss(base, q) - 1);
            (tot[k] = tot[k] || []).push(d);
            return `${k} ${pct(d[1])}/${pct(d[0])} 覆盖${pct(cover(o))}`;
          });
        console.log(tf, h, s, base.length, row.join(' | '));
      }
  for (const k of KINDS) console.log('平均', k, '八成', pct(avg(tot[k].map(d => d[1]))), '一半', pct(avg(tot[k].map(d => d[0]))));
}

const SYMS = { SI_F: '白银', ES_F: '标普500', HG_F: '铜', EURUSD_X: '欧元美元', JPY_X: '美元日元', ETHUSDT: '以太坊' };
const block = { '1d': t => new Date(t).getUTCFullYear(), '4h': t => new Date(t).getUTCFullYear() * 4 + Math.floor(new Date(t).getUTCMonth() / 3), '1h': t => new Date(t).getUTCFullYear() * 12 + new Date(t).getUTCMonth() };
const mul = seed => () => ((seed = (seed * 48271) % 2147483647) - 1) / 2147483646;
function final(kind, dir) {
  for (const tf of TFS)
    for (const h of HS) {
      const per = {};
      for (const s in SYMS) {
        const b = load(path.join(dir, `${s}-${tf}.json`)),
          a = run(b, tf, h, 'atr'),
          o = run(b, tf, h, kind),
          base = loss(a, 1),
          bl = {};
        o.forEach((r, i) => {
          const g = (bl[block[tf](r.ts)] = bl[block[tf](r.ts)] || [0, 0, 0]);
          g[0] += pin(0.8, r.y, r.v[1]) - pin(0.8, a[i].y, a[i].v[1]);
          g[1] += pin(0.8, a[i].y, a[i].v[1]);
          g[2]++;
        });
        /* 波动高中低：按尺子在前 500 根里的位置分 */
        const ss = o.map(r => r.s),
          vb = [[], [], []],
          sl = {};
        o.forEach((r, i) => {
          if (i >= 500) {
            let c = 0;
            for (let j = i - 500; j < i; j++) if (ss[j] < ss[i]) c++;
            vb[Math.min(2, Math.floor(c / 167))].push(r);
          }
          const k = tf == '1d' ? rgSlot(tf, rgNext(b, r.i, 1, tf)[0]) : Math.floor(rgSlot(tf, rgNext(b, r.i, 1, tf)[0]) / 4);
          (sl[k] = sl[k] || []).push(r);
        });
        per[s] = { n: o.length, d: loss(o, 1) / base - 1, d50: loss(o, 0) / loss(a, 0) - 1, c: cover(o), ca: cover(a), c50: o.filter(r => r.y <= r.v[0]).length / o.length, w: avg(o.map(r => r.v[1])) / avg(a.map(r => r.v[1])) - 1, vb: vb.map(cover), va: null, sl: Object.fromEntries(Object.entries(sl).filter(([, v]) => v.length >= 100).map(([k, v]) => [k, cover(v)])), bl };
      }
      const P = Object.values(per),
        keys = [...new Set(P.flatMap(p => Object.keys(p.bl)))],
        rnd = mul(7),
        bs = [];
      for (let r = 0; r < 4000; r++) {
        const pick = keys.map(() => keys[Math.floor(rnd() * keys.length)]),
          v = P.map(p => {
            let x = 0,
              y = 0;
            for (const k of pick) if (p.bl[k]) ((x += p.bl[k][0]), (y += p.bl[k][1]));
            return y ? x / y : 0;
          });
        bs.push(avg(v));
      }
      bs.sort((x, y) => x - y);
      console.log(`\n== ${tf} 之后 ${h} 根：损失 ${pct(avg(P.map(p => p.d)))} [${pct(bs[33])}, ${pct(bs[3966])}]，变好 ${P.filter(p => p.d < 0).length}/6，覆盖 ${pct(avg(P.map(p => p.c)))}（atr ${pct(avg(P.map(p => p.ca)))}），一半那条 ${pct(avg(P.map(p => p.d50)))}、覆盖 ${pct(avg(P.map(p => p.c50)))}`);
      for (const s in per) {
        const p = per[s];
        console.log(` ${SYMS[s]} n=${p.n} 损失${pct(p.d)} 宽度${pct(p.w)} 覆盖${pct(p.c)} 低中高 ${p.vb.map(pct).join(' ')} 时段 ${Object.entries(p.sl).map(([k, v]) => k + ':' + pct(v)).join(' ')}`);
      }
    }
}
module.exports = { run, fit, loss, cover };
if (require.main === module) {
  const a = n => process.argv[process.argv.indexOf('--' + n) + 1];
  process.argv.includes('--dev') ? dev(a('dev'), a('gc1d')) : final(a('final'), a('data'));
}
