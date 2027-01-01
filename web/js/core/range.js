/* 接下来大概走多远（纯计算）：从现价起，之后 h 根K线的最高、最低离现价最远到哪，一半 / 八成的时候不超过多少。
   只管走多远，不管往哪边走。做法和检验见 docs/BACKTEST.md 第 23 节。
   距离 = 波动尺子 × 倍数。
   尺子：最近 1 / 5 / 22 根的平均波幅按固定权重合起来，再按时段调整（日内看钟点，日线看星期几：同一时段平常有多大）。
   倍数：这个品种自己最近 RG_CAL 次已经走完的结果里取 50% / 80% 分位，每一次都只用当时看得到的K线 */
const RG_SLOT = 40, // 每个时段看最近多少次
  RG_LONG = 100, // 长期平均看多少根
  RG_CAL = 500,
  RG_MIN = 200, // 已经走完的不到这么多次就不给
  RG_W = [-0.091, 0.152, 0.391, 0.261]; // 常数、1 根、5 根、22 根的权重（对数，剩下的归长期平均），只在挑选用的行情上拟合
const rgSlot = (tf, ts) => (tf == '1d' ? new Date(ts).getUTCDay() : new Date(ts).getUTCHours());
/* 之后 h 根落在什么时刻：照抄一周前同一时刻之后的 h 根（周末、每天休市的那一小时自然跳过）；没有就按固定步长 */
function rgNext(b, i, h, tf) {
  const t = b[i].timestamp,
    w = 6048e5;
  let lo = 0,
    hi = i;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    b[m].timestamp <= t - w ? (lo = m) : (hi = m - 1);
  }
  const ok = b[lo].timestamp == t - w && lo + h <= i;
  return Array.from({ length: h }, (_, j) => (ok ? b[lo + j + 1].timestamp + w : t + (j + 1) * STEP[tf]));
}
/* 每根收盘时的几把尺子。kind：atr 现在的 ATR(14)；ew 指数平均；har 三种平均合起来；带 s 的再按时段调整。
   返回 sig(i, h)：第 i 根收盘时，之后 h 根的波动尺子 */
function rgScale(b, tf, kind, W = RG_W) {
  const n = b.length,
    sea = kind.endsWith('S'),
    tr = b.map((x, i) => (i ? Math.max(x.high, b[i - 1].close) - Math.min(x.low, b[i - 1].close) : x.high - x.low)),
    hist = {}, // 时段 -> 最近若干次“这一根 ÷ 当时平常的一根”
    snap = new Array(n), // 每根收盘时各时段的系数
    u = new Array(n);
  let sum = 0,
    f = {};
  for (let i = 0; i < n; i++) {
    const s = sea ? rgSlot(tf, b[i].timestamp) : 0;
    u[i] = tr[i] / (f[s] || 1);
    if (sea && i >= RG_LONG && sum > 0) {
      const a = (hist[s] = hist[s] || []);
      a.push((tr[i] * RG_LONG) / sum);
      if (a.length > RG_SLOT) a.shift();
      f = { ...f, [s]: (a.reduce((x, y) => x + y, 0) + 10) / (a.length + 10) };
    }
    snap[i] = f;
    sum += tr[i] - (i >= RG_LONG ? tr[i - RG_LONG] : 0);
  }
  const cs = [0];
  u.forEach((v, i) => cs.push(cs[i] + v));
  const mean = (i, k) => (cs[i + 1] - cs[Math.max(0, i + 1 - k)]) / Math.min(k, i + 1),
    ew = kind.startsWith('ew') ? ema(u, 10) : null,
    level = i => {
      if (ew) return ew[i];
      if (kind.startsWith('atr')) return mean(i, 14);
      const L = mean(i, RG_LONG) || 1e-12,
        q = k => Math.log(Math.max(mean(i, k), L * 0.05) / L);
      return L * Math.exp(W[0] + W[1] * q(1) + W[2] * q(5) + W[3] * q(22));
    };
  return {
    u,
    mean,
    sig: (i, h) =>
      level(i) * Math.sqrt(sea ? rgNext(b, i, h, tf).reduce((s, t) => s + (snap[i][rgSlot(tf, t)] || 1) ** 2, 0) : h),
  };
}
/* 第 i 根收盘后 h 根里，最高、最低离这根收盘最远到哪；还没走完返回 null */
function rgReach(b, i, h) {
  if (i + h >= b.length) return null;
  let m = 0;
  for (let j = i + 1; j <= i + h; j++) m = Math.max(m, b[j].high - b[i].close, b[i].close - b[j].low);
  return m;
}
const rgQ = (sorted, q) => sorted[Math.min(sorted.length - 1, Math.ceil(q * (sorted.length + 1)) - 1)];
/* 过了检验、可以写出来的：1 小时看之后 1 根和 5 根，4 小时看之后 1 根。别的周期没过（或没测过），不给 */
const RG_OK = { '1h': [1, 5], '4h': [1] };
/* 现在的预估。b：已收盘K线（升序）。返回 [{ tf, h, i 从第几根收盘算起, px 那根的收盘, end 到什么时候为止,
   r50, r80 一半 / 八成的时候不超过的距离, n 倍数用了几次, hit, hn 倒回去逐次照做一遍：hn 次里有 hit 次说八成时真在里面 }]；
   周期不在 RG_OK 里、或K线不够时返回 [] */
function rgNow(b, tf) {
  const hs = RG_OK[tf] || [],
    all = b.length;
  b = b.slice(-2000);
  const off = all - b.length,
    last = b.length - 1;
  if (!hs.length || last - 150 < RG_MIN) return [];
  const { sig } = rgScale(b, tf, 'harS');
  return hs.flatMap(h => {
    const z = [],
      done = []; // 最近 RG_CAL 次已经走完的，从小到大
    let hit = 0,
      hn = 0;
    const at = v => {
      let lo = 0,
        hi = done.length;
      while (lo < hi) {
        const m = (lo + hi) >> 1;
        done[m] < v ? (lo = m + 1) : (hi = m);
      }
      return lo;
    };
    for (let i = 150; i <= last; i++) {
      const k = i - h - 150; // 到这一根收盘，刚走完的那一次
      if (k >= 0) {
        done.splice(at(z[k]), 0, z[k]);
        if (k >= RG_CAL) done.splice(at(z[k - RG_CAL]), 1);
      }
      if (i == last) break;
      const y = rgReach(b, i, h);
      if (y == null) continue;
      z[i - 150] = y / Math.max(sig(i, h), 1e-12);
      /* 隔 h 根数一次，免得同一段行情重复数 */
      if (done.length >= RG_MIN && (last - i) % h == 0) {
        hn++;
        if (z[i - 150] <= rgQ(done, 0.8)) hit++;
      }
    }
    if (done.length < RG_MIN) return [];
    const s = sig(last, h);
    if (!(s > b[last].close * 1e-7)) return []; // 价格一直没动
    return [
      {
        tf,
        h,
        i: last + off,
        px: b[last].close,
        end: nxt(tf, rgNext(b, last, h, tf)[h - 1]),
        r50: rgQ(done, 0.5) * s,
        r80: rgQ(done, 0.8) * s,
        n: done.length,
        hit,
        hn,
      },
    ];
  });
}
