/* 入场记录（纯计算，SPEC 3.3.24）：每笔交易开仓那一刻，条件单（summary.js 的 entryCheck）在日线、4 小时、1 小时上各满足几项，
   再按满足的程度分组看盈亏。判断全部来自 entryCheck，这里不另写规则；只用开仓前已收盘的K线，现价用开仓价。
   结果第一次算出来就存下（页面 journal.js → 本机 var/journal.json），以后规则或门槛改了，旧记录不跟着变；near 记下当时的位置门槛 */
const EN_TFS = ['1d', '4h', '1h'];
/* 三项是一项接一项看的（趋势 → 位置 → K线信号），所以满足几项就等于差在哪一项 */
const EN_NAMES = {
  all: '三项都满足',
  nocandle: '到了价位，没等K线信号',
  noplace: '趋势对，没到价位',
  none: '大周期没方向',
  against: '和大周期反着做',
};
/* 开仓前最后一根已收盘的K线，离开仓最多隔一根K线再加这么久（周末加假日）；隔得更久说明中间缺K线，不能拿来算 */
const EN_GAP = 5 * 864e5;

/* t：交易 { isBuy, openTs, openRate }；all：{ 周期: K线数组（升序） }。返回 { tfs: { 周期: 记录 }, stale }。
   某个周期算不了就不在 tfs 里：它自己或任何更大的周期缺数据（大周期不全，方向会算错）、已收盘K线不够、中间有缺口。
   stale：K线还没更新到开仓那一刻（页面开久了没重新加载），重新取一次就能算 */
function entryAt(t, all) {
  const Cx = {},
    gap = {},
    tfs = {};
  let stale = false;
  for (const k of TFS) {
    const b = all[k] || [];
    if (!b.length) continue;
    if (nxt(k, b[b.length - 1].timestamp) <= t.openTs) {
      gap[k] = 1;
      stale = true;
      continue;
    }
    let n = b.length;
    while (n && nxt(k, b[n - 1].timestamp) > t.openTs) n--;
    if (!n) continue;
    if (t.openTs - nxt(k, b[n - 1].timestamp) > STEP[k] + EN_GAP) gap[k] = 1;
    Cx[k] = ctx(k, b.slice(Math.max(0, n - 600), n));
  }
  for (const T of EN_TFS) {
    const up = TFS.slice(TFS.indexOf(T));
    if (up.some(k => !Cx[k] || gap[k]) || !Cx[T].ok) continue;
    const e = entryCheck({ tf: T, m: analyzeMTF(T, Cx, t.openRate), px: t.openRate });
    if (!e) continue;
    const { trend, place, candle } = e.steps;
    tfs[T] = {
      want: e.want,
      n: e.n,
      conflict: trend.conflict,
      place: place.ok,
      candle: candle.ok,
      lv: place.lv ? { price: place.lv.price, atr: place.lv.atr } : null,
      kind: candle.trig ? candle.trig.kind : '',
      near: ENTRY_NEAR,
    };
  }
  return { tfs, stale };
}
/* 一条记录归到哪一组。条件单是按大周期的方向列的，交易方向和它相反时，满足几项都不算数 */
const entryCls = (r, isBuy) =>
  !r.want ? 'none' : r.want !== (isBuy ? 1 : -1) ? 'against' : r.n == 3 ? 'all' : r.n == 2 ? 'nocandle' : 'noplace';
/* 一行里的短写：3/3、2/3、没方向、反向 */
const entryShort = (r, isBuy) => ({ none: '没方向', against: '反向' })[entryCls(r, isBuy)] || `${r.n}/3`;

/* 汇总：rows [{ t 交易, tfs 记录 }]，只统计已平仓的。每个周期：n 笔数、miss 没有记录的笔数、
   groups [{ key, name, n, win, net }]（没有的组不列）、top 笔数最多的那一组（并列时没有） */
function entryStats(rows) {
  const done = rows.filter(r => r.t.closeTs != null && r.t.netProfit != null);
  return EN_TFS.map(tf => {
    const a = done.filter(r => r.tfs && r.tfs[tf]),
      groups = Object.entries(EN_NAMES)
        .map(([key, name]) => {
          const g = a.filter(r => entryCls(r.tfs[tf], r.t.isBuy) === key);
          return {
            key,
            name,
            n: g.length,
            win: g.filter(r => r.t.netProfit > 0).length,
            net: g.reduce((s, r) => s + r.t.netProfit, 0),
          };
        })
        .filter(g => g.n),
      [p, q] = [...groups].sort((x, y) => y.n - x.n);
    return { tf, n: a.length, miss: done.length - a.length, groups, top: p && !(q && q.n === p.n) ? p : null };
  });
}
