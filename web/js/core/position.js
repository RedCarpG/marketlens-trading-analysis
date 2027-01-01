/* 买多少、什么时候走（纯计算，SPEC 3.3.30）。两件事都不预测涨跌，只用你自己定的数和已经发生的事：
     sizePlan   按最多愿意亏的钱和止损距离，倒算该买多少
     exitFacts  一笔持仓现在的处境：止损、大周期方向、入场时靠着的价位、走到过哪、前面的价位、临近的数据
   门槛都沿用已有的：止损太近 0.5 / 太远 3 个 ATR、离开仓价 30% 以上当作没设（review.js），收盘越过价位 0.25 个 ATR 才算破（和情景的止损缓冲同一个数）。
   exitFacts 只说事实，不说该不该平仓：移动止损和固定目标都检验过，没有哪种明显更好（docs/BACKTEST.md 第 22 节） */
const SZ_TIGHT = 0.5,
  SZ_WIDE = 3,
  EX_BREAK = 0.25,
  EX_FAR = 0.3;

/* risk 最多亏多少、entry 入场价、stop 止损价、cap 本金（可不填）、atr、target 前面最近的反向价位（可没有）。金额和报价用同一种货币。
   止损在入场下方就是做多，上方是做空。填得不全或不合理时返回 { err }（还没填时 err 为 ''）。
   返回 { dir, units, notional 约值, dist 止损距离, distAtr, lev 要几倍杠杆（没填本金为 null）, pct 亏掉本金的比例,
          own 不用杠杆时最多买多少 { units, loss }（本金够时为 null）, gain 到 target 赚多少, rr 是亏的几倍, warn: 'tight' | 'wide' | null } */
function sizePlan({ risk, entry, stop, cap = null, atr = null, target = null }) {
  const pos = v => Number.isFinite(v) && v > 0;
  if (!pos(risk) || !pos(stop) || !pos(entry)) return { err: '' };
  if (stop === entry) return { err: '止损不能和入场价一样' };
  if (Math.abs(stop - entry) / entry >= EX_FAR) return { err: '止损离入场价太远，检查一下有没有填错' };
  const dir = stop < entry ? 1 : -1,
    dist = Math.abs(entry - stop),
    units = risk / dist,
    notional = units * entry,
    c = pos(cap) ? cap : null,
    distAtr = pos(atr) ? dist / atr : null,
    ahead = pos(target) && (target - entry) * dir > 0 ? Math.abs(target - entry) : null;
  if (c && risk > c) return { err: '最多亏的钱比本金还多' };
  return {
    dir,
    units,
    notional,
    dist,
    distAtr,
    lev: c ? notional / c : null,
    pct: c ? risk / c : null,
    own: c && notional > c ? { units: c / entry, loss: (c / entry) * dist } : null,
    gain: ahead == null ? null : ahead * units,
    rr: ahead == null ? null : ahead / dist,
    warn: distAtr == null ? null : distAtr < SZ_TIGHT ? 'tight' : distAtr > SZ_WIDE ? 'wide' : null,
  };
}
/* 止损可以放的地方：下方支撑、上方阻力外面 0.25 个 ATR。keys 是 mainLv 的结果；没有就是 null */
const stopSpots = (keys, atr) => ({
  long: keys.sup.length
    ? { lv: Math.max(...keys.sup.map(l => l.p)), p: Math.max(...keys.sup.map(l => l.p)) - EX_BREAK * atr }
    : null,
  short: keys.res.length
    ? { lv: Math.min(...keys.res.map(l => l.p)), p: Math.min(...keys.res.map(l => l.p)) + EX_BREAK * atr }
    : null,
});

/* p：持仓 { isBuy, openTs, openRate, units, sl, tp }；px 现价；m：当前周期的 analyzeMTF；tf；bars：当前周期K线（算收没收盘破位）；
   path：用来看走到过哪的K线（越细越好，要覆盖开仓那一刻，否则给 null）；rec：开仓时这个周期的入场记录（entrylog.js，没有就 null）；
   events：[{ ts, name }] 已挑好的重要事件；now。
   返回 { dir, r 现在赚了初始风险的几倍（没有有效止损时为 null）, items: [{ k, s: 'ok' | 'warn' | 'none', ...各自的数 }], n 要留意几处 } */
function exitFacts({ p, px, m, tf, bars, path, rec = null, events = [], now }) {
  const dir = p.isBuy ? 1 : -1,
    x = m.t.a.a,
    o = p.openRate,
    sl = p.sl > 0 && Math.abs(p.sl - o) / o < EX_FAR ? p.sl : null,
    /* 止损已经移到开仓价或更有利的一侧：不再有“初始风险”可比，R 算不出来 */
    risk = sl != null && (o - sl) * dir > 0 ? Math.abs(o - sl) : null,
    R = v => ((v - o) * dir) / risk,
    want = m.conf ? 0 : m.want || 0,
    items = [];
  items.push(
    sl == null
      ? { k: 'stop', s: 'warn', set: false }
      : { k: 'stop', s: 'ok', set: true, price: sl, atr: Math.abs(px - sl) / x, pnl: (sl - o) * dir * p.units }
  );
  items.push({
    k: 'trend',
    s: want === dir ? 'ok' : want ? 'warn' : 'none',
    want,
    conflict: !!m.conf,
    was: rec ? rec.want : null,
  });
  /* 入场时靠着的价位：只有当时顺着大周期、而且真的到了价位才看 */
  if (rec && rec.want === dir && rec.place == 'ok' && rec.lv) {
    const done = closed(tf, bars).filter(b => b.timestamp >= p.openTs),
      lost = done.length > 0 && (rec.lv.price - done[done.length - 1].close) * dir > EX_BREAK * x;
    items.push({ k: 'base', s: lost ? 'warn' : 'ok', price: rec.lv.price, lost });
  }
  /* 走到过哪：不看开仓那一根（里面有开仓以前的价格），所以可能略小 */
  const seen = (path || []).filter(b => b.timestamp > p.openTs),
    best = Math.max(0, (px - o) * dir, ...seen.map(b => ((dir > 0 ? b.high : b.low) - o) * dir)),
    cur = (px - o) * dir;
  items.push({
    k: 'path',
    s: best >= x && cur < 0 ? 'warn' : 'none',
    best,
    cur,
    bestR: risk ? best / risk : null,
    curR: risk ? R(px) : null,
    seen: !!path,
  });
  const ahead = m.L.filter(l => isKey(l, tf) && (l.p - px) * dir > 0).sort(
    (a, b) => Math.abs(a.p - px) - Math.abs(b.p - px)
  )[0];
  items.push({ k: 'ahead', s: 'none', lv: ahead ? { price: ahead.p, atr: Math.abs(ahead.p - px) / x } : null });
  const ev = events.filter(e => e.ts > now && e.ts - now <= 24 * 36e5).sort((a, b) => a.ts - b.ts);
  if (ev.length)
    items.push({
      k: 'event',
      s: 'warn',
      ts: ev[0].ts,
      names: [...new Set(ev.filter(e => e.ts === ev[0].ts).map(e => e.name))],
    });
  return { dir, r: risk ? R(px) : null, items, n: items.filter(i => i.s == 'warn').length };
}
