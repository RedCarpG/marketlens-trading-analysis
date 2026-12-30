// 移动止损是不是比固定 2 倍风险目标好：同一批入场，只换出场，逐笔相减。标准在看结果之前写在 docs/BACKTEST.md 第 22 节。
//   node tools/exit-study.js --fetch 文件夹     取行情（要能上网的电脑；Yahoo 和 Binance 的公开接口），已有的不重取
//   node tools/exit-study.js --data 文件夹      出结果
const fs = require('fs');
const path = require('path');
const { loadCore } = require('../core/load');
const { createYahoo, aggregate, KEY } = require('../server/yahoo');
const { signals } = require('./rule-study');
const { agg } = require('./entry-study');
const btSim = loadCore()('btSim');

/* 都没有在前面几节测过。成本是估计：往返点差 0.05%，隔夜费年化 5%（比黄金那份保守）；以太坊同比特币 */
const C = { spreadPct: 0.05, carry: 5 };
const SYMS = [
  ['SI=F', '白银', C],
  ['ES=F', '标普 500', C],
  ['HG=F', '铜', C],
  ['EURUSD=X', '欧元美元', C],
  ['JPY=X', '美元日元', C],
  ['ETHUSDT', '以太坊', { spreadPct: 0.2, carry: 0 }],
];
/* 最长都是 100 根，免得只是因为拿得更久。前两个是要比的，其余只作参考 */
const EX = {
  移动3: { tgtR: 0, trail: 3, hold: 100 },
  固定2: { tgtR: 2, hold: 100 },
  移动2: { tgtR: 0, trail: 2, hold: 100 },
  移动4: { tgtR: 0, trail: 4, hold: 100 },
  固定1: { tgtR: 1, hold: 100 },
  固定3: { tgtR: 3, hold: 100 },
  只有止损: { tgtR: 0, hold: 100 },
};
/* 差要大过这么多才算：止损按价位成交，实际会滑一点，移动止损全靠止损出场，占的便宜更多 */
const SLIP = 0.03;
const TFS = ['1d', '4h', '1h'];
const file = (dir, s, tf) => path.join(dir, `${s.replace(/\W/g, '_')}-${tf}.json`);
const avg = a => a.reduce((s, v) => s + v, 0) / a.length;

async function getAll(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const y = createYahoo(),
    wait = ms => new Promise(r => setTimeout(r, ms)),
    put = (s, tf, b) => {
      fs.writeFileSync(file(dir, s, tf), JSON.stringify(b));
      console.log(s, tf, b.length, b.length && new Date(b[0].timestamp).toISOString().slice(0, 10), b.length && new Date(b.at(-1).timestamp).toISOString().slice(0, 10));
    };
  for (const [s] of SYMS) {
    if (['1w', ...TFS].every(tf => fs.existsSync(file(dir, s, tf)))) continue;
    if (s !== 'ETHUSDT') {
      for (const tf of ['1w', ...TFS]) {
        put(s, tf, (await y.candles(s, tf, 1e6)).slice(0, -1)); // 最后一根可能没收盘
        await wait(1500);
      }
      continue;
    }
    const h = [];
    for (let t = Date.UTC(2017, 7, 17); ; ) {
      const r = await fetch(`https://api.binance.com/api/v3/klines?symbol=${s}&interval=1h&limit=1000&startTime=${t}`);
      if (!r.ok) throw new Error(`Binance 返回 ${r.status}`);
      const j = await r.json();
      for (const k of j)
        if (k[6] < Date.now()) h.push({ timestamp: k[0], open: +k[1], high: +k[2], low: +k[3], close: +k[4], volume: +k[5] });
      if (j.length < 1000) break;
      t = j.at(-1)[0] + 36e5;
      await wait(300);
    }
    const d = aggregate(h, t => Math.floor(t / 864e5) * 864e5);
    put(s, '1h', h);
    put(s, '4h', aggregate(h, KEY['4h']).slice(0, -1));
    put(s, '1d', d.slice(0, -1));
    put(s, '1w', aggregate(d, KEY['1w']).slice(0, -1));
  }
}

/* 入场不挑：趋势满足（第 21 节的定义）的每一根都顺势入场，止损 2 ATR。每种出场各算一遍 */
function entries(all, tf, cost) {
  const { B, S } = signals(all, tf),
    out = [];
  for (const s of S) {
    if (!s.d || s.i + 100 >= B.length) continue;
    const e = B[s.i].close,
      tr = { i: s.i, dir: s.d, entry: e, stop: e - s.d * 2 * s.atr, tgt: NaN, atr: s.atr },
      r = {};
    for (const k in EX) r[k] = btSim(B, tr, { maxHold: 100, spread: 0, fee: 0, ...cost, exit: EX[k] });
    if (Object.values(r).every(v => v.R != null)) out.push({ ts: s.ts, d: s.d, r });
  }
  return out;
}
/* 相邻的入场、同一时间的不同品种都互相牵连：按时间成块重抽，同一块里所有品种一起抽；各品种先平均，再对品种平均 */
function boot(groups, f, tf, q, n = 4000) {
  let seed = 7;
  const R = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    /* 1d 的一笔能拿上一百根，块取一年；4h 一个季度，1h 一个月 */
    span = { '1d': 12, '4h': 3, '1h': 1 }[tf],
    m = new Map();
  groups.forEach((rows, g) => {
    for (const r of rows) {
      const t = new Date(r.ts),
        k = Math.floor((t.getUTCFullYear() * 12 + t.getUTCMonth()) / span);
      if (!m.has(k)) m.set(k, groups.map(() => [0, 0]));
      const a = m.get(k)[g];
      a[0] += f(r);
      a[1]++;
    }
  });
  const bl = [...m.values()],
    v = Array.from({ length: n }, () => {
      const a = groups.map(() => [0, 0]);
      for (let i = 0; i < bl.length; i++) bl[Math.floor(R() * bl.length)].forEach((b, g) => ((a[g][0] += b[0]), (a[g][1] += b[1])));
      return avg(a.filter(x => x[1]).map(x => x[0] / x[1]));
    }).sort((a, b) => a - b);
  return { mean: avg(groups.map(x => avg(x.map(f)))), lo: v[Math.floor(n * q)], hi: v[Math.ceil(n * (1 - q)) - 1] };
}

const f2 = v => (v >= 0 ? '+' : '') + v.toFixed(2),
  ci = b => `${f2(b.mean)} [${f2(b.lo)}, ${f2(b.hi)}]`,
  diff = r => r.r.移动3.R - r.r.固定2.R;
function print(tf, G, names) {
  const q = 0.05 / 3, // 三个周期一起看，单边 5% 除以 3
    d = boot(G, diff, tf, q),
    each = G.map(g => avg(g.map(diff))),
    good = each.filter(v => v > 0).length,
    ok = d.lo > SLIP && good >= Math.ceil((G.length * 2) / 3);
  console.log(`\n${tf} · 入场 ${G.map((g, i) => names[i] + ' ' + g.length).join('、')}`);
  console.log(`移动3 − 固定2：${ci(d)}，${good}/${G.length} 个品种为正（${each.map((v, i) => names[i] + f2(v)).join(' ')}）${ok ? '  << 过线' : '  没过线'}`);
  console.log(`  做多 ${f2(avg(G.map(g => avg(g.filter(r => r.d > 0).map(diff)))))}  做空 ${f2(avg(G.map(g => avg(g.filter(r => r.d < 0).map(diff)))))}`);
  for (const k in EX) {
    const all = G.map(g => g.map(r => r.r[k]));
    console.log(
      `  ${k} 净R ${ci(boot(G, r => r.r[k].R, tf, 0.025))}，盈利 ${(avg(all.map(a => a.filter(v => v.R > 0).length / a.length)) * 100).toFixed(0)}%，平均拿 ${avg(all.map(a => avg(a.map(v => v.bars)))).toFixed(0)} 根，去掉最好的 5% 后净R ${f2(avg(all.map(a => avg(a.map(v => v.R).sort((x, y) => x - y).slice(0, Math.floor(a.length * 0.95))))))}`
    );
  }
}
function run(dir) {
  for (const tf of TFS) {
    const G = SYMS.map(([s, , cost]) => {
      const all = Object.fromEntries(['1h', '4h', '1d', '1w'].map(k => [k, JSON.parse(fs.readFileSync(file(dir, s, k), 'utf8'))]));
      return entries(all, tf, cost);
    });
    print(tf, G, SYMS.map(s => s[1]));
  }
}
/* 空白对照：六份随机行情当六个品种，差应该在 0 附近。每根K线走 480 小步：entry-study.js 的 walk 只有 24 步，
   步子粗，价格一步跨过止损、却按止损价成交，凭空给移动止损多算 0.03R */
function fineWalk(seed, tf, n) {
  let a = (seed * 7919) | 0,
    p = 2000;
  const R = () => {
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    },
    step = { '1h': 36e5, '4h': 144e5, '1d': 864e5 }[tf],
    out = [];
  for (let i = 0; i < n; i++) {
    const o = p;
    let h = p,
      l = p;
    for (let k = 0; k < 480; k++) {
      p *= R() < 0.5 ? 0.99955 : 1.00045;
      if (p > h) h = p;
      if (p < l) l = p;
    }
    out.push({ timestamp: Date.UTC(2006, 0, 2) + i * step, open: o, high: h, low: l, close: p, volume: 1 });
  }
  const all = { [tf]: out };
  for (const k of ['1d', '1w']) if (k !== tf) all[k] = agg(out, k);
  return all;
}
function blank() {
  for (const tf of TFS) print(tf, [1, 2, 3, 4, 5, 6].map(s => entries(fineWalk(s, tf, tf === '1h' ? 20000 : 6000), tf, {})), ['一', '二', '三', '四', '五', '六']);
}
if (require.main === module) {
  const arg = k => (process.argv.includes('--' + k) ? process.argv[process.argv.indexOf('--' + k) + 1] : null);
  if (arg('fetch')) getAll(arg('fetch')).catch(e => (console.error(e.message), process.exit(1)));
  else if (arg('data')) run(arg('data'));
  else blank();
}
module.exports = { entries, boot, fineWalk, SYMS, EX };
