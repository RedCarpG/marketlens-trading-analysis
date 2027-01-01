/* 给页面以外的调用方（本地代理、Cirra 插件）的三个入口（纯计算）：
   analyzeCandles  从各周期K线直接得到分析，不用自己拼 ctx 和 analyzeMTF；
   describeState   把分析压成几句只有事实的话（各周期方向、现价离最近的关键价位多远），给 AI 或语音用。
   watchPoints     按固定规则挑出这会儿要留意的地方（周期方向相反、贴着价位、快公布数据、波动偏大）。
   describeState 故意不带评分、结论和情景：这些规则回测没有可靠优势（docs/BACKTEST.md），说出来容易被当成买卖建议 */

/* all：{ 周期: K线数组（旧到新，最后一根可以没收盘） }，要有 tf 本身，更大的周期有几个算几个；
   px：最新价，不给时用 tf 最后一根的收盘。返回 { tf, C（各周期 ctx）, px, m（analyzeMTF 的结果，已收盘K线不足时为 null） } */
function analyzeCandles(tf, all, px) {
  if (!TFS.includes(tf)) throw new Error(`周期须为 ${TFS.join(' / ')}`);
  const C = {};
  TFS.slice(TFS.indexOf(tf)).forEach(k => {
    if (all && all[k] && all[k].length) C[k] = ctx(k, all[k]);
  });
  const bars = (all && all[tf]) || [],
    price = px ?? (bars.length ? bars[bars.length - 1].close : null);
  return { tf, C, px: price, m: C[tf] && price != null ? analyzeMTF(tf, C, price) : null };
}

/* 一句话里价位旁边的说明：来自哪些周期、被挡回几次 */
const lvNote = l => l.tfs.map(k => TFN[k]).join('、') + (l.touch >= 2 ? `，挡回 ${l.touch} 次` : '');

/* o：analyzeCandles 的返回值，再加 name（念出来的品种名，如“黄金 GOLD”）和 dp（价格小数位，默认 2）。
   返回 { text, lines, facts }：text 是 lines 拼起来的一段；facts 是同样内容的结构化数据，调用方想自己组织句子时用。
   距离都按 tf 的 ATR 计。只描述，不给方向上的结论 */
function describeState(o) {
  const { name, tf, C, m, px, dp = 2 } = o,
    f = v => v.toFixed(dp),
    trend = [...TFS]
      .slice(TFS.indexOf(tf))
      .reverse()
      .filter(k => C[k])
      .map(k => ({ tf: k, bias: C[k].a ? C[k].bias : null, ok: !!C[k].ok }));
  if (!m) {
    const line = `${name} ${TFN[tf]}已收盘的K线不够，暂时没有分析。`;
    return {
      text: line,
      lines: [line],
      facts: { tf, px: px ?? null, atr: null, trend, support: null, resistance: null, asof: null },
    };
  }
  const x = m.t.a.a,
    key = m.L.filter(l => isKey(l, tf)),
    near = side =>
      key.filter(l => (side > 0 ? l.p <= px : l.p > px)).sort((a, b) => Math.abs(a.p - px) - Math.abs(b.p - px))[0] ||
      null,
    fact = l => l && { price: l.p, tfs: l.tfs, touch: l.touch, atr: +(Math.abs(l.p - px) / x).toFixed(1) },
    sup = near(1),
    res = near(-1),
    say = (l, word, where) => {
      if (!l) return `${where}没有算出关键${word}`;
      const d = Math.abs(l.p - px) / x;
      return d <= 0.15
        ? `现价就在${word} ${f(l.p)} 附近（${lvNote(l)}）`
        : `${where}最近的${word}是 ${f(l.p)}（${lvNote(l)}），离现价 ${d.toFixed(1)} 个 ATR`;
    },
    lines = [
      `${name} 现价 ${f(px)}。`,
      `各周期方向（按均线）：${trend.map(t => TFN[t.tf] + (t.bias == null ? '数据不足' : BT[t.bias] + (t.ok ? '' : '（K线偏少，仅作参考）'))).join('，')}。`,
      `${TFN[tf]}上，${say(sup, '支撑', '下方')}；${say(res, '阻力', '上方')}。`,
      `${TFN[tf]}一根K线平常的波动（ATR）约 ${f(x)}。`,
    ];
  return {
    text: lines.join(''),
    lines,
    facts: { tf, px, atr: x, trend, support: fact(sup), resistance: fact(res), asof: m.t.asof },
  };
}

/* 入场条件（页面分析页最上面那张“条件单”用，2026-12-29）。用户做中短期，按“先趋势、再位置、再K线信号”的顺序看，
   这里把现有规则的结果排成这三项，各自是 ok（满足）/ wait（还在等）/ no（现在不看），不加新的判断：
     trend   大周期给出的方向：analyzeMTF 的 want（周线为准，日线和它相反算冲突）。没有方向或冲突 → no，后两项也都是 no；
             against：本周期自己的方向正好和它相反（只用来提醒，不影响满足几项）
     place   价格回到顺方向一侧最近的关键价位（做多看下方支撑，做空看上方阻力，isKey 的那些）不到 ENTRY_NEAR 个 ATR → ok；
             更远 → wait；那一侧没有关键价位 → no
     candle  scenarios 在价位上找到了同方向、仍有效（已触发，没止损没到目标）的触发K线 → ok，这时 place 用它所在的价位、也算 ok；
             价位到了还没有 → wait；价位没到 → no
   n 是满足了几项；plan 是那次触发的入场 / 止损 / 目标 / 盈亏比（没有触发时为 null）。
   ENTRY_NEAR 换成 0.3–2 都没有差别；三项凑齐以后入场也不比同方向随便入场好（docs/BACKTEST.md 第 20 节），这里只是换个摆法，不是信号。
   o：analyzeCandles 的返回值（要 tf、m、px）。m 为空时返回 null */
const ENTRY_NEAR = 0.6;
function entryCheck(o) {
  const { tf, m, px } = o;
  if (!m) return null;
  const x = m.t.a.a,
    want = m.conf ? 0 : m.want || 0,
    hit = want
      ? m.sc
          .flatMap(c => (c.lv ? c.trigs.map(g => ({ g, lv: c.lv })) : []))
          .find(h => h.g.dir == want && h.g.state == '已触发')
      : null,
    side = m.L.filter(l => isKey(l, tf) && (want > 0 ? l.p <= px : l.p > px)).sort(
      (a, b) => Math.abs(a.p - px) - Math.abs(b.p - px)
    )[0],
    l = hit ? hit.lv : want ? side || null : null,
    lv = l && { price: l.p, tfs: l.tfs, touch: l.touch, atr: +(Math.abs(l.p - px) / x).toFixed(1) },
    near = !!hit || (!!lv && Math.abs(l.p - px) / x <= ENTRY_NEAR),
    g = hit && hit.g,
    steps = {
      trend: {
        ok: want ? 'ok' : 'no',
        want,
        conflict: !!m.conf,
        against: !!want && !!m.t.ok && m.t.bias === -want,
        chain: m.chain,
      },
      place: { ok: !want || !lv ? 'no' : near ? 'ok' : 'wait', lv },
      candle: { ok: g ? 'ok' : want && near ? 'wait' : 'no', trig: g || null },
    };
  return {
    tf,
    want,
    steps,
    n: Object.values(steps).filter(s => s.ok == 'ok').length,
    plan: g ? { entry: g.entry, stop: g.stop, tgt: g.tgt, rr: g.rr, ts: g.ts } : null,
  };
}

/* 几个周期的方向合成一句话（条件单顶上那行，2026-12-30）：只说一致不一致，不说该不该进场。
   list：[{ tf, bias（1 / 0 / -1）, ok }]，按从大到小排；K线不足的不参与判断，写在最后。能比的不到两个时返回 '' */
function tfLine(list) {
  const use = list.filter(t => t.ok),
    lack = list.filter(t => !t.ok),
    nm = a => a.map(t => TFN[t.tf]).join('、'),
    grp = b => use.filter(t => t.bias === b),
    [up, down, flat] = [grp(1), grp(-1), grp(0)],
    part = [
      [up, '偏多'],
      [down, '偏空'],
      [flat, '震荡'],
    ]
      .filter(([a]) => a.length)
      .map(([a, w]) => ({ a, w, i: use.indexOf(a[0]) }))
      .sort((x, y) => x.i - y.i)
      .map(({ a, w }) => nm(a) + w)
      .join('，');
  if (use.length < 2) return '';
  const s =
    flat.length == use.length
      ? `${nm(use)}都在震荡，没有明确方向`
      : up.length == use.length || down.length == use.length
        ? `方向一致：${nm(use)}都${up.length ? '偏多' : '偏空'}`
        : up.length && down.length
          ? `方向不一致：${part}`
          : `还没完全一致：${part}`;
  return s + (lack.length ? `（${nm(lack)}K线不足，没算进来）` : '');
}

/* 要留意的地方（0.4.0 起，Cirra“讲盘面”用）。四条固定规则，门槛是先定的起点，没有回测过，用过再调：
     trend  各周期里有偏多也有偏空（K线偏少、数据不足的周期不算，震荡不算反向）
     near   离最近的关键支撑或阻力不到 WATCH_NEAR 个 ATR
     event  WATCH_SOON 小时内有重要事件（哪些算重要由调用方挑好）
     vol    ATR 比过去一年 WATCH_VOL% 以上的时候大；能比的不到 20 根不说
   只列事实，不说会往哪走。o：{ facts（describeState 的）, vol（volState 的结果，可为 null）, events [{ ts, name }], now, dp }
   返回 [{ k, text }]，一条都没有时是空数组 */
const WATCH_NEAR = 0.5,
  WATCH_SOON = 24,
  WATCH_VOL = 80;
function watchPoints({ facts, vol = null, events = [], now, dp = 2 }) {
  const out = [],
    names = b =>
      facts.trend
        .filter(t => t.ok && t.bias === b)
        .map(t => TFN[t.tf])
        .join('、'),
    up = names(1),
    down = names(-1);
  if (up && down) out.push({ k: 'trend', text: `各周期方向不一致：${up}偏多，${down}偏空` });
  for (const [l, word] of [
    [facts.support, '支撑'],
    [facts.resistance, '阻力'],
  ]) {
    /* facts 里的 atr 取过整，这里用原始价格算 */
    const d = l && facts.atr > 0 ? Math.abs(l.price - facts.px) / facts.atr : null;
    if (d != null && d < WATCH_NEAR)
      out.push({ k: 'near', text: `现价离${word} ${l.price.toFixed(dp)} 很近，不到 ${WATCH_NEAR} 个 ATR` });
  }
  const soon = events.filter(e => e.ts > now && e.ts - now <= WATCH_SOON * 36e5);
  if (soon.length)
    out.push({ k: 'event', text: `${WATCH_SOON} 小时内要公布：${[...new Set(soon.map(e => e.name))].join('、')}` });
  if (vol && vol.n >= 20 && (vol.below / vol.n) * 100 > WATCH_VOL)
    out.push({ k: 'vol', text: `波动比平常大：${volText(vol, { T: facts.tf, dp })}` });
  return out;
}
