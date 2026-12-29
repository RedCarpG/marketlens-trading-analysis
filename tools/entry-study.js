// 条件单检验：趋势、位置、K线信号三项（core/summary.js 的 entryCheck）凑齐之后，实际走势怎么样；「位置」的门槛换几个值比较。
// 做法和判断标准写在 docs/BACKTEST.md 第 20 节（看结果之前定的）。纯计算，行情从文件夹读，格式同 var/history/<名称>/<周期>.json。
//   node tools/entry-study.js --dir var/history/gc --tf 1d --from 2005-09-01 --cost gold
//   node tools/entry-study.js --walk 1 --tf 1d            空白对照：没有规律的随机行情
// 结果打印出来；--out 文件.json 另存完整结果。
const fs = require('fs');
const os = require('os');
const path = require('path');
const { Worker, isMainThread, parentPort, workerData } = require('worker_threads');
const { loadCore } = require('../core/load');

const get = loadCore();
const [TFS, nxt, bkt, ctx, analyzeMTF, entryCheck, btCount, btSim, isKey, BT_COSTS] = [
  'TFS',
  'nxt',
  'bkt',
  'ctx',
  'analyzeMTF',
  'entryCheck',
  'btCount',
  'btSim',
  'isKey',
  'BT_COSTS',
].map(get);

const NEAR = [0.3, 0.6, 1, 1.5, 2]; // 位置门槛，单位 ATR
const HS = [5, 10, 20];
const HOLD = 50;
const DRAWS = 20; // 每次入场配多少个随机入场
const WIN = 600;

const rng = seed => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const avg = a => (a.length ? a.reduce((s, v) => s + v, 0) / a.length : null);

/* 日线聚合出周线、月线 */
function agg(bars, tf) {
  const out = [];
  for (const b of bars) {
    const k = bkt(tf, b.timestamp),
      x = out.at(-1);
    if (x && x.timestamp === k) {
      x.high = Math.max(x.high, b.high);
      x.low = Math.min(x.low, b.low);
      x.close = b.close;
      x.volume += b.volume || 0;
    } else out.push({ ...b, timestamp: k });
  }
  return out;
}

/* 逐根回放：每根收盘时只用当时已收盘的K线，调用页面同一套函数，记下条件单的样子 */
function replay(all, { tf, from = -Infinity, to = Infinity, warm = 150 }) {
  const B = all[tf],
    tfs = TFS.slice(TFS.indexOf(tf)).filter(k => all[k] && all[k].length),
    cache = {},
    steps = [],
    others = [];
  let lastTs = null;
  for (let i = warm; i < B.length; i++) {
    if (B[i].timestamp < from) continue;
    if (B[i].timestamp > to) break;
    const t = nxt(tf, B[i].timestamp),
      C = {};
    for (const k of tfs) {
      const m = k === tf ? i + 1 : btCount(all[k], k, t);
      if (!m) continue;
      const key = all[k][m - 1].timestamp;
      if (!cache[k] || cache[k].key !== key) cache[k] = { key, c: ctx(k, all[k].slice(Math.max(0, m - WIN), m)) };
      C[k] = cache[k].c;
    }
    const c = C[tf];
    if (!c || !c.a || !c.ok) continue;
    const px = B[i].close,
      m = analyzeMTF(tf, C, px),
      e = m && entryCheck({ tf, m, px });
    if (!e) continue;
    const x = c.a.a,
      want = e.want,
      /* 顺方向一侧最近的关键价位离收盘多远（不管有没有触发K线），门槛比较用 */
      ds = m.L.filter(l => want && isKey(l, tf) && (want > 0 ? l.p <= px : l.p > px)).map(l => Math.abs(l.p - px) / x),
      s = { i, ts: B[i].timestamp, atr: x, want, n: e.n, d: ds.length ? Math.min(...ds) : null };
    /* 三项凑齐的第一根：同一根触发K线只算一次 */
    if (e.n === 3 && e.plan.ts !== lastTs) {
      lastTs = e.plan.ts;
      s.ev = { ts: lastTs, stop: e.plan.stop, tgt: e.plan.tgt, lvd: Math.abs(e.steps.place.lv.price - px) / x };
    }
    steps.push(s);
    /* 同样的K线信号，但趋势那一项不满足（逆大周期、冲突、没方向） */
    for (const g of m.sc.flatMap(q => q.trigs))
      if (g.ago === 0 && g.state === '已触发' && g.dir !== want)
        others.push({ i, ts: B[i].timestamp, dir: g.dir, entry: px, stop: g.stop, tgt: g.tgt, atr: x });
  }
  return { B, tf, steps, others };
}
/* 同一件事分成几段、每个 CPU 核跑一段：每根只看自己之前的K线，分段不影响结果。段的接头处同一根触发K线可能记两次，合并时去掉 */
async function replayAll(all, o, jobs = os.availableParallelism()) {
  const ts = all[o.tf].map(b => b.timestamp).filter((t, i) => i >= 150 && t >= (o.from ?? -Infinity) && t <= (o.to ?? Infinity)),
    size = Math.ceil(ts.length / jobs),
    cuts = [];
  for (let i = 0; i < ts.length; i += size) cuts.push([ts[i], ts[Math.min(ts.length, i + size) - 1]]);
  const rs = await Promise.all(
      cuts.map(
        ([from, to]) =>
          new Promise((ok, no) =>
            new Worker(__filename, { workerData: { all, o: { ...o, from, to } } }).once('message', ok).once('error', no)
          )
      )
    ),
    seen = new Set(),
    steps = rs.flatMap(r => r.steps);
  for (const s of steps)
    if (s.ev) {
      if (seen.has(s.ev.ts)) delete s.ev;
      else seen.add(s.ev.ts);
    }
  return { B: all[o.tf], tf: o.tf, steps, others: rs.flatMap(r => r.others) };
}

/* 按时间段成块重抽的 95% 区间：相邻的入场结果互相牵连，不能当成独立的 */
function boot(rows, val, key, { B = 2000, seed = 7 } = {}) {
  const g = new Map();
  for (const r of rows) {
    const v = val(r);
    if (v == null || !Number.isFinite(v)) continue;
    const k = key(r.ts),
      a = g.get(k) || [0, 0];
    a[0] += v;
    a[1]++;
    g.set(k, a);
  }
  const blocks = [...g.values()],
    n = blocks.reduce((s, b) => s + b[1], 0);
  if (!n) return { n: 0 };
  const mean = blocks.reduce((s, b) => s + b[0], 0) / n,
    R = rng(seed),
    ms = [];
  for (let k = 0; k < B; k++) {
    let s = 0,
      c = 0;
    for (let j = 0; j < blocks.length; j++) {
      const b = blocks[Math.floor(R() * blocks.length)];
      s += b[0];
      c += b[1];
    }
    ms.push(s / c);
  }
  ms.sort((a, b) => a - b);
  return { n, mean, lo: ms[Math.floor(B * 0.025)], hi: ms[Math.floor(B * 0.975)] };
}

function study(run, o) {
  const { B, steps, others } = run;
  if (!steps.length) throw new Error('没有可回放的K线');
  const cost = o.cost || {},
    opt = exit => ({ maxHold: HOLD, spread: 0, fee: 0, exit }),
    optC = exit => ({ ...opt(exit), ...cost }),
    q = ts => new Date(ts).getUTCFullYear() * 4 + Math.floor(new Date(ts).getUTCMonth() / 3),
    yr = ts => new Date(ts).getUTCFullYear(),
    mon = ts => new Date(ts).getUTCFullYear() * 12 + new Date(ts).getUTCMonth(),
    key = o.tf === '1d' ? q : mon,
    cut = steps[Math.floor((steps.length * 2) / 3)].ts,
    parts = (rows, val) => ({
      all: boot(rows, val, key),
      is: boot(rows.filter(r => r.ts < cut), val, key),
      oos: boot(rows.filter(r => r.ts >= cut), val, key),
    }),
    R = rng(11);
  const on = steps.filter(s => s.want),
    fwd = (s, h, d) => (s.i + h < B.length ? ((B[s.i + h].close - B[s.i].close) * d) / s.atr : null);
  /* 同一年、同一方向、趋势满足的所有K线：对照池。先用过季度，在随机行情上“离支撑近”会凭空好 0.1 ATR
     （离支撑近 = 比这一季的平均价低，而平均里含了之后的价格），改成年，剩下的偏差用随机行情量 */
  const pool = new Map();
  for (const s of on) {
    const k = yr(s.ts) + '|' + s.want;
    if (!pool.has(k)) pool.set(k, { s: [], f: {} });
    pool.get(k).s.push(s);
  }
  for (const p of pool.values()) for (const h of HS) p.f[h] = avg(p.s.map(s => fwd(s, h, s.want)).filter(v => v != null));
  const poolOf = s => pool.get(yr(s.ts) + '|' + s.want);
  for (const s of on) {
    s.f = Object.fromEntries(HS.map(h => [h, fwd(s, h, s.want)]));
    s.e = Object.fromEntries(HS.map(h => [h, s.f[h] == null ? null : s.f[h] - poolOf(s).f[h]]));
  }
  /* 三项凑齐：按条件单上的止损、目标模拟；对照 = 同一年同方向随便挑一根入场，止损和目标离入场一样远（按 ATR） */
  const sim = (tr, exit, withCost = true) => {
    const r = btSim(B, tr, withCost ? optC(exit) : opt(exit));
    return r.R ?? null;
  };
  const evs = on
    .filter(s => s.ev)
    .map(s => {
      const px = B[s.i].close,
        tr = { i: s.i, dir: s.want, entry: px, stop: s.ev.stop, tgt: s.ev.tgt, atr: s.atr },
        rk = Math.abs(px - s.ev.stop) / s.atr,
        tg = Math.abs(s.ev.tgt - px) / s.atr,
        cand = poolOf(s).s,
        rnd = [],
        rndT = [];
      for (let k = 0; k < DRAWS; k++) {
        const c = cand[Math.floor(R() * cand.length)],
          p = B[c.i].close,
          t = { i: c.i, dir: s.want, entry: p, stop: p - s.want * rk * c.atr, tgt: p + s.want * tg * c.atr, atr: c.atr },
          a = sim(t),
          b = sim(t, { tgtR: 0, trail: 2 });
        if (a != null) rnd.push(a);
        if (b != null) rndT.push(b);
      }
      const gross = sim(tr, null, false),
        net = sim(tr),
        trail = sim(tr, { tgtR: 0, trail: 2 }),
        c0 = avg(rnd),
        c1 = avg(rndT);
      return {
        ts: s.ts,
        dir: s.want,
        lvd: s.ev.lvd,
        risk: rk,
        gross,
        net,
        trail,
        rnd: c0,
        vs: net == null || c0 == null ? null : net - c0,
        vsT: trail == null || c1 == null ? null : trail - c1,
        e: s.e,
      };
    });
  const res = {
    tf: o.tf,
    from: steps[0].ts,
    to: steps.at(-1).ts,
    cut,
    bars: steps.length,
    trendOn: on.length / steps.length,
    hold: (B[steps.at(-1).i].close / B[steps[0].i].close - 1) * 100,
  };
  /* 趋势这一项：顺方向持有 h 根，扣掉整段时间本来的涨跌 */
  res.trend = Object.fromEntries(
    HS.map(h => {
      const dr = avg(steps.map(s => fwd(s, h, 1)).filter(v => v != null));
      return [h, parts(on, s => (s.f[h] == null ? null : s.f[h] - dr * s.want))];
    })
  );
  const wins = evs.filter(e => e.net != null);
  res.full = {
    n: evs.length,
    hit: wins.filter(e => e.net > 0).length / (wins.length || 1),
    gross: parts(evs, e => e.gross),
    net: parts(evs, e => e.net),
    rnd: parts(evs, e => e.rnd),
    vs: parts(evs, e => e.vs),
    trail: parts(evs, e => e.trail),
    vsTrail: parts(evs, e => e.vsT),
    long: boot(evs.filter(e => e.dir > 0), e => e.net, key),
    short: boot(evs.filter(e => e.dir < 0), e => e.net, key),
    edge: Object.fromEntries(HS.map(h => [h, parts(evs, e => e.e[h])])),
  };
  res.noTrend = parts(
    others.map(t => ({ ts: t.ts, r: sim(t) })),
    t => t.r
  );
  /* 位置门槛：离价位不到 X 的那些K线（不管有没有触发），比同一年同方向的平均好多少；以及之后 10 根内凑齐三项的比例 */
  const evI = new Set(steps.filter(s => s.ev).map(s => s.i)),
    soon = s => Array.from({ length: 10 }, (_, k) => s.i + 1 + k).some(i => evI.has(i));
  steps.forEach((s, k) => (s.prev = steps[k - 1]));
  res.near = NEAR.map(x => {
    const z = on.filter(s => s.d != null && s.d <= x),
      first = z.filter(s => {
        const p = s.prev;
        return !p || p.want !== s.want || p.d == null || p.d > x;
      });
    return {
      x,
      share: z.length / on.length,
      visits: first.length,
      soon: first.length ? first.filter(soon).length / first.length : null,
      edge: Object.fromEntries(HS.map(h => [h, parts(z, s => s.e[h])])),
      /* 三项凑齐、并且那根收盘离价位也不到 X 时 */
      strict: parts(
        evs.filter(e => e.lvd <= x),
        e => e.net
      ),
    };
  });
  const far = on.filter(s => s.d == null || s.d > 2);
  res.far = { share: far.length / on.length, edge: Object.fromEntries(HS.map(h => [h, parts(far, s => s.e[h])])) };
  res.events = evs;
  return res;
}

/* 没有规律的随机行情（1d 或更小的周期），大周期由它聚合 */
function walk(seed, tf, n) {
  const R = rng(seed),
    g = () => Math.sqrt(-2 * Math.log(R() || 1e-9)) * Math.cos(6.283185 * R()),
    st = { '1h': 36e5, '4h': 144e5, '1d': 864e5 }[tf],
    out = [];
  let p = 2000;
  for (let i = 0; i < n; i++) {
    const o = p;
    let hi = p,
      lo = p;
    for (let k = 0; k < 24; k++) {
      p *= Math.exp(g() * 0.002);
      hi = Math.max(hi, p);
      lo = Math.min(lo, p);
    }
    out.push({ timestamp: Date.UTC(2006, 0, 2) + i * st, open: o, high: hi, low: lo, close: p, volume: 1 });
  }
  const all = { [tf]: out };
  for (const k of TFS.slice(TFS.indexOf(tf) + 1)) all[k] = agg(out, k);
  return all;
}

function loadDir(dir) {
  const all = {};
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.json')))
    all[f.replace(/\.json$/, '')] = JSON.parse(fs.readFileSync(path.join(dir, f), 'utf8')).bars.map(
      ([timestamp, open, high, low, close, volume]) => ({ timestamp, open, high, low, close, volume })
    );
  return all;
}

const f2 = v => (v == null || !Number.isFinite(v) ? '—' : (v >= 0 ? '+' : '') + v.toFixed(2));
const ci = b => (b && b.n ? `${f2(b.mean)} [${f2(b.lo)}, ${f2(b.hi)}]（${b.n}）` : '—');
const p3 = p => `${ci(p.all)}  前2/3 ${ci(p.is)}  后1/3 ${ci(p.oos)}`;
const day = t => new Date(t).toISOString().slice(0, 10);
function print(r, name) {
  console.log(`\n== ${name} ${r.tf} · ${day(r.from)} → ${day(r.to)} · ${r.bars} 根 · 同期 ${f2(r.hold)}% · 后1/3 自 ${day(r.cut)} · 趋势满足 ${(r.trendOn * 100).toFixed(0)}%`);
  console.log(`趋势（10 根，ATR，扣漂移） ${p3(r.trend[10])}`);
  const f = r.full;
  console.log(`三项凑齐 ${f.n} 次，盈利比例 ${(f.hit * 100).toFixed(0)}%`);
  for (const [k, t] of [['gross', '毛R'], ['net', '净R'], ['rnd', '随便入场净R'], ['vs', '净R − 随便入场'], ['trail', '移动止损净R'], ['vsTrail', '移动止损 − 随便入场']])
    console.log(`  ${t}  ${p3(f[k])}`);
  console.log(`  做多净R ${ci(f.long)}  做空净R ${ci(f.short)}`);
  for (const h of HS) console.log(`  ${h} 根后比同期同方向多走（ATR） ${p3(f.edge[h])}`);
  console.log(`K线信号有、趋势不满足 净R  ${p3(r.noTrend)}`);
  for (const z of r.near)
    console.log(`位置 ≤${z.x}：占 ${(z.share * 100).toFixed(0)}%，走近 ${z.visits} 次、10 根内凑齐 ${z.soon == null ? '—' : (z.soon * 100).toFixed(0) + '%'}；10 根 ${p3(z.edge[10])}；凑齐且这么近 净R ${p3(z.strict)}`);
  console.log(`位置 >2：占 ${(r.far.share * 100).toFixed(0)}%；10 根 ${p3(r.far.edge[10])}`);
}

async function main() {
  const arg = (k, d) => {
      const i = process.argv.indexOf('--' + k);
      return i < 0 ? d : process.argv[i + 1];
    },
    tf = arg('tf', '1d'),
    seed = arg('walk'),
    dir = arg('dir'),
    date = s => (s ? Date.parse(s + 'T00:00:00Z') : undefined);
  if (!seed && !dir) throw new Error('用 --dir 行情文件夹 或 --walk 种子');
  const all = seed ? walk(+seed, tf, +arg('n', 6000)) : loadDir(dir);
  if (!all[tf]) throw new Error(`没有 ${tf} 的K线`);
  const c = arg('cost', 'none');
  if (c !== 'none' && !BT_COSTS[c]) throw new Error('--cost 只能是 none / gold / btc');
  const o = { tf, from: date(arg('from')), to: date(arg('to')) },
    r = study(await replayAll(all, o), { tf, cost: BT_COSTS[c] });
  print(r, seed ? '随机行情 ' + seed : path.basename(dir));
  if (arg('out')) fs.writeFileSync(arg('out'), JSON.stringify(r));
}

if (!isMainThread && workerData && workerData.all) {
  const { steps, others } = replay(workerData.all, workerData.o);
  parentPort.postMessage({ steps, others });
} else if (require.main === module)
  main().catch(e => {
    console.error(e.message);
    process.exit(1);
  });
module.exports = { replay, replayAll, study, walk, boot, agg };
