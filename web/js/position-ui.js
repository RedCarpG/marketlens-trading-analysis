/* 分析页的“离场检查”（有持仓才出现）和“买多少”。计算在 core/position.js，这里只管摆出来（SPEC 3.3.30） */
/* SZ：最多亏多少、本金，记在本机浏览器里（不进分析包、不交给 Cirra）；SZP：这次打开以后填的入场价和止损，按品种记，不存 */
const SZ = { risk: '', cap: '', ...LS.get('size', {}) },
  SZP = {};
let exSel = null;
const szOf = () => (SZP[cur.sym] ||= { entry: '', stop: '' });
const usd = v => '$' + Math.abs(v).toLocaleString('en-US', { maximumFractionDigits: Math.abs(v) < 100 ? 2 : 0 });
/* 数量：大于 100 取整，小的留到看得出差别 */
const szUnits = v => (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(2) : v.toPrecision(2));

function szBlock(m) {
  const P = szOf(),
    px = bars[bars.length - 1].close,
    x = m.t.a.a,
    f = v => v.toFixed(cur.p),
    L = mainLv(m.L, px, x, tf),
    spot = stopSpots(L, x),
    entry = P.entry === '' ? px : +P.entry,
    stop = +P.stop,
    next = (stop < entry ? L.res : L.sup).map(l => l.p).filter(p => (stop < entry ? p > entry : p < entry)),
    target = next.length ? next.reduce((a, b) => (Math.abs(a - entry) < Math.abs(b - entry) ? a : b)) : null,
    r = sizePlan({ risk: +SZ.risk, entry, stop, cap: +SZ.cap, atr: x, target }),
    inp = (k, label, ph, v) =>
      `<label><small>${label}</small><input type="number" step="any" min="0" inputmode="decimal" data-sz="${k}" value="${esc(String(v))}" placeholder="${ph}"></label>`,
    spotBtn = (s, w) =>
      s
        ? `<button class="chip" data-szs="${f(s.p)}" title="${w} ${f(s.lv)} 外面 0.25 个 ATR，和情景里算止损的办法一样">${w}外 ${f(s.p)}</button>`
        : '',
    side = r.dir > 0 ? '买' : '卖空',
    out = r.err
      ? `<p class="szno warn">${r.err}</p>`
      : r.err === ''
        ? '<p class="szno">填最多愿意亏多少和止损价，就能算出该买多少</p>'
        : `<div class="szr"><b>最多${side} ${szUnits(r.units)} 单位</b><span>约值 ${usd(r.notional)}，到止损亏 ${usd(+SZ.risk)}</span></div><ul class="szl">${[
            r.own &&
              `<li class="w">要 ${r.lev.toFixed(1)} 倍杠杆。不用杠杆最多 ${szUnits(r.own.units)} 单位，到止损亏 ${usd(r.own.loss)}</li>`,
            r.lev != null && !r.own && '<li>本金够，不用杠杆</li>',
            r.pct != null && `<li>亏到止损是本金的 ${(r.pct * 100).toFixed(1)}%</li>`,
            r.warn == 'tight' &&
              `<li class="w">止损只有 ${r.distAtr.toFixed(1)} 个 ATR，${TFN[tf]}平常的波动就可能碰到</li>`,
            r.warn == 'wide' && `<li class="w">止损有 ${r.distAtr.toFixed(1)} 个 ATR，偏远</li>`,
            r.rr != null &&
              `<li>到最近的${r.dir > 0 ? '阻力' : '支撑'} ${f(target)} 赚 ${usd(r.gain)}，是亏的 ${r.rr.toFixed(1)} 倍</li>`,
          ]
            .filter(Boolean)
            .join('')}</ul>`;
  return blk(
    'sz',
    '买多少 <span class="mu">按最多愿意亏的钱算</span>',
    `<div class="szi">${inp('risk', '最多亏（美元）', '例如 100', SZ.risk)}${inp('stop', '止损价', '到这里认错', P.stop)}${inp('entry', '入场价', '现价 ' + f(px), P.entry)}${inp('cap', '本金（可不填）', '美元', SZ.cap)}</div>
<div class="szs">${spot.long || spot.short ? '<small>止损放在</small>' : ''}${spotBtn(spot.long, '支撑')}${spotBtn(spot.short, '阻力')}</div>
${out}
${more('怎么算的', '数量 = 最多亏的钱 ÷ 入场价和止损价的差。止损在入场价下面算做多，上面算做空。没有算点差和隔夜费；跳空时成交价会比止损更差，实际可能亏得更多。1 单位按报价的一个单位算（黄金是 1 盎司，比特币是 1 个），下单前在 eToro 里核对一遍金额。最多亏多少和本金只记在这个浏览器里。')}`
  );
}
/* 走到过哪要用的K线：已加载、又覆盖开仓那一刻的最细一个周期 */
const exPath = ts => {
  const k = ['15m', '1h', '4h', '1d'].find(t => ALL[t] && ALL[t].length && ALL[t][0].timestamp <= ts);
  return k ? ALL[k] : null;
};
function exBlock(m) {
  if (!hasTr() || !TR || TR.sym !== cur.sym || TR.err || !TR.open.length) return '';
  const all = [...TR.open].sort((a, b) => b.openTs - a.openTs),
    p = all.find(t => t.id == exSel) || all[0],
    px = bars[bars.length - 1].close,
    f = v => v.toFixed(cur.p),
    now = Date.now(),
    e = exitFacts({
      p,
      px,
      m,
      tf,
      bars,
      path: exPath(p.openTs),
      rec: entryOf(p).tfs[tf] || null,
      events: ((EV && EV.events) || []).filter(evHot).map(v => ({ ts: v.ts, name: evShort(v) })),
      now,
    }),
    sd = p.isBuy ? '多' : '空',
    wd = p.isBuy ? '支撑' : '阻力',
    R = v => `${v >= 0 ? '+' : '−'}${Math.abs(v).toFixed(1)} 倍`,
    say = {
      stop: i =>
        i.set
          ? [
              `止损 ${f(i.price)}，还有 ${i.atr.toFixed(1)} 个 ATR`,
              `走到那里${i.pnl < 0 ? '亏' : '还赚'} ${money(Math.abs(i.pnl), null, 0)}`,
            ]
          : ['没有设止损', `${p.isBuy ? '跌' : '涨'}到哪里认错，现在没有定`],
      trend: i => [
        i.want
          ? `大周期${BT[i.want]}，和这笔${i.want === e.dir ? '同向' : '相反'}`
          : i.conflict
            ? '大周期互相打架'
            : '大周期没有方向',
        i.was == null
          ? ''
          : i.was === i.want
            ? '和开仓时一样'
            : `开仓时${i.was ? `是${BT[i.was]}` : '没有方向'}，已经变了`,
      ],
      base: i => [
        `入场时靠着的${wd} ${f(i.price)} ${i.lost ? '已经收盘破了' : '还守着'}`,
        i.lost ? '当初入场的理由之一不在了' : `${TFN[tf]}收盘越过它 0.25 个 ATR 才算破`,
      ],
      path: i => [
        i.curR != null
          ? `现在 ${R(i.curR)}风险${i.seen ? `，最好到过 ${R(i.bestR)}` : ''}`
          : `现在${i.cur >= 0 ? '赚' : '亏'} ${f(Math.abs(i.cur))}${i.seen ? `，最好赚到过 ${f(i.best)}` : ''}`,
        i.s == 'warn'
          ? '赚过 1 个 ATR 以上，现在变成亏的'
          : i.curR != null
            ? '以开仓时愿意亏的钱为 1 倍'
            : '价格差，不是金额',
      ],
      ahead: i => [
        i.lv
          ? `前面的${p.isBuy ? '阻力' : '支撑'} ${f(i.lv.price)}，${i.lv.atr < 0.15 ? '就在眼前' : `还有 ${i.lv.atr.toFixed(1)} 个 ATR`}`
          : `前面没有关键${p.isBuy ? '阻力' : '支撑'}`,
        p.tp > 0 ? `你的止盈在 ${f(p.tp)}` : '没有设止盈',
      ],
      event: i => [
        `${new Date(i.ts).toDateString() == new Date(now).toDateString() ? '今天' : '明天'} ${evTime(i.ts)} 公布${esc(i.names.slice(0, 2).join('、'))}`,
        '公布前后波动可能变大',
      ],
    },
    rows = e.items
      .map(i => {
        const [t, s] = say[i.k](i);
        return `<div class="exi ${i.s}"><i>${{ ok: '✓', warn: '!', none: '·' }[i.s]}</i><span><b>${t}</b>${s ? `<small>${s}</small>` : ''}</span></div>`;
      })
      .join(''),
    tabs =
      all.length > 1
        ? `<div class="exs">${all.map(t => `<button class="chip${t === p ? ' on' : ''}" data-exs="${esc(String(t.id))}">${t.isBuy ? '多' : '空'} @${f(t.openRate)}</button>`).join('')}</div>`
        : '';
  return blk(
    'ex',
    `离场检查 <span class="mu">${sd} @${f(p.openRate)} · ${e.n ? `${e.n} 处要留意` : '没有要留意的'}</span>`,
    `${tabs}<div class="exl">${rows}</div>
<p class="mu sm enote" title="见 docs/BACKTEST.md 第 22 节">只列事实，不是平仓建议。移动止损和固定目标都检验过，没有哪种明显更好。${TR.demo ? '这是模拟持仓。' : ''}</p>`
  );
}
/* 点击和输入：由 panel.js 的事件委托调用，处理了就返回 true */
function posClick(q) {
  let x;
  if ((x = q('[data-szs]'))) {
    szOf().stop = x.dataset.szs;
    const el = document.querySelector('[data-sz="stop"]');
    if (el) el.value = x.dataset.szs;
  } else if ((x = q('[data-exs]'))) exSel = x.dataset.exs;
  else return false;
  aiRedraw();
  return true;
}
function posInput(el) {
  const k = el.dataset.sz;
  if (!k) return;
  if (k == 'risk' || k == 'cap') {
    SZ[k] = el.value;
    LS.set('size', SZ);
  } else szOf()[k] = el.value;
  aiRedraw();
}
/* 换品种后输入框还在原地，把这个品种自己的入场价和止损写回去（没换品种时，正在打字的不动） */
let posSym = null;
function posSync() {
  const moved = posSym !== cur.sym;
  posSym = cur.sym;
  document.querySelectorAll('#pn [data-sz]').forEach(el => {
    const k = el.dataset.sz,
      v = String(k in SZ ? SZ[k] : szOf()[k]);
    if ((moved || el !== document.activeElement) && el.value !== v) el.value = v;
  });
}
