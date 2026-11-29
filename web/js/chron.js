/* 大事记：大周期的转折“查得到当时发生了什么”（SPEC 3.3.21）。数据在 chron-data.js，按品种挂在 config.js 的 chron 上。
   - 转折用现成的那一套：core/levels.js 的 pivots（ctx().pv，前高前低用的就是它），这里不另算；
   - 转折那根K线前后 N 根以内有大事记条目的，在转折处画一个小圆环，不在图上写字；悬停那根K线看标题和当时的说法，
     点圆环在事件页的清单里找到那一条（来源链接在那里）；对不上任何条目的转折什么都不画；
   - 只在月线、周线、日线上有（月线、周线默认开，日线默认关，更小的周期不做：小转折不配解释）；
   - 代理每天存下的新闻标题（server/newslog.js）：转折那一两天有存下来的，同样画环，悬停时列出最早的几条。
   这些是当时的事和当时的说法，不是原因，也不能用来猜下一次。 */

/* ===== 纯计算（不碰页面，tests/chron.test.js 在 Node 里跑） ===== */
/* 转折那根K线前后各看几根：月线只看当月，周线前后各 1 周，日线前后各 2 个交易日 */
const CHRON_N = { '1M': 0, '1w': 1, '1d': 2 };
const chronTs = d => Date.parse(d + 'T00:00:00Z');
const chronDay = ts => new Date(ts).toISOString().slice(0, 10);
/* pv（pivots 的结果：最近 30 个摆动高点和 30 个摆动低点）→ [{ i 第几根, ts, p 价格, hi 是高点 }]，按时间排 */
function chronTurns(bs, pv) {
  const at = new Map(bs.map((b, i) => [b.timestamp, i])),
    out = [];
  [
    [pv.hs, 1],
    [pv.ls, 0],
  ].forEach(([a, hi]) =>
    (a || []).forEach(q => {
      const i = at.get(q.ts);
      if (i != null) out.push({ i, ts: q.ts, p: q.p, hi });
    })
  );
  return out.sort((a, b) => a.i - b.i || b.hi - a.hi);
}
/* 第 i 根前后 n 根盖住的时间段 [a, b) */
function chronSpan(bs, tf, i, n) {
  return [bs[Math.max(0, i - n)].timestamp, nxt(tf, bs[Math.min(bs.length - 1, i + n)].timestamp)];
}
/* 这段时间里的条目（条目是一天或一段日子，沾上边就算），离 mid 近的在前 */
function chronIn(items, a, b, mid) {
  const d = x => Math.abs((chronTs(x.d) + chronTs(x.e || x.d) + 864e5) / 2 - mid);
  return items
    .filter(x => chronTs(x.d) < b && chronTs(x.e || x.d) + 864e5 > a)
    .sort((x, y) => d(x) - d(y) || (x.d < y.d ? -1 : 1));
}
/* 每个转折配上它前后 n 根以内的条目（ev，可能是空的） */
function chronMatch(bs, turns, items, tf, n = CHRON_N[tf]) {
  return turns.map(t => {
    const [a, b] = chronSpan(bs, tf, t.i, n);
    return { ...t, ev: chronIn(items, a, b, (t.ts + nxt(tf, t.ts)) / 2) };
  });
}
/* 量两个数（from 起）：转折里对得上条目的占多少；随便挑一根K线，按同样的窗口碰上条目的机会有多大（巧合的底数） */
function chronCover(bs, pv, items, tf, n = CHRON_N[tf], from = 0) {
  const turns = chronMatch(bs, chronTurns(bs, pv), items, tf, n).filter(t => t.ts >= from);
  let all = 0,
    hit = 0;
  bs.forEach((b, i) => {
    if (b.timestamp < from) return;
    all++;
    const [a, z] = chronSpan(bs, tf, i, n);
    if (chronIn(items, a, z, 0).length) hit++;
  });
  return { turns: turns.length, matched: turns.filter(t => t.ev.length).length, bars: all, base: all ? hit / all : 0 };
}

/* ===== 页面 ===== */
const chronOf = () => (cur && cur.chron && typeof CHRON != 'undefined' && CHRON[cur.chron]) || null;
/* “标注”菜单里只有一项“大事记”，但月线周线和日线各记各的开关（cg 默认开，cgd 默认关）；更小的周期没有 */
const chronKey = () => (tf == '1M' || tf == '1w' ? 'cg' : tf == '1d' ? 'cgd' : null);
const chronOn = () => !!(chronOf() && chronKey() && MK[chronKey()] && cur.src != 'csv');
/* 模拟品种的价格是随机生成的，和真实日期对不上：照样画（演示页和云端只有模拟数据，不然看不到这个功能），
   但圆环用次要色，悬停卡和清单上都写一句 */
const chronSim = () => cur.src == 'demo';
const CHRON_SIM = '模拟数据：价格是随机生成的，和这些日期的真实行情对不上，这里只是看个样子。',
  CHRON_NOT = '这些是当时发生的事和当时的说法，不是原因，也不能用来猜下一次。';
const chronWin = () => ({ '1M': '当月', '1w': '前后一周内', '1d': '前后两个交易日内' })[tf] || '';
const chronDate = x => {
  const f = d => `${+d.slice(0, 4)}年${+d.slice(5, 7)}月${+d.slice(8)}日`;
  return x.e ? `${f(x.d)} – ${+x.e.slice(5, 7)}月${+x.e.slice(8)}日` : f(x.d);
};
const chronNwTopic = () => (cur && cur.chron && cur.news) || '';

/* 存下来的新闻标题（代理，server/newslog.js）：CHN.days 哪几天有、各几条；CHN.got 取过的那几天的标题 */
let CHN = { key: '', days: new Map(), got: new Map() },
  CHSEL = null,
  chronMemo = { key: '', turns: [], at: new Map() };
async function chronNwDays() {
  const topic = chronNwTopic();
  if (!LOCAL || !topic || chronSim()) return;
  if (CHN.key == topic && Date.now() - CHN.at < 10 * 60e3) return;
  CHN = { key: topic, at: Date.now(), days: CHN.key == topic ? CHN.days : new Map(), got: new Map() };
  try {
    const r = await fetch(`/api/newslog/days?topic=${topic}`);
    if (!r.ok) return;
    const j = await r.json();
    if (CHN.key != topic) return;
    CHN.days = new Map((j.days || []).map(d => [d.day, d.n]));
    chronMemo.key = '';
    if (lastM) drawMarks(lastM);
  } catch (_) {}
}
/* 转折那一两天：日线就是那天和第二天；周线、月线先在日线里找到这一根里最高（最低）的那天。没有日线就不配标题 */
function chronNwSpan(t) {
  let day = t.ts;
  if (tf != '1d') {
    const ds = (ALL['1d'] || []).filter(b => b.timestamp >= t.ts && b.timestamp < nxt(tf, t.ts));
    if (!ds.length) return null;
    day = ds.reduce((a, b) => ((t.hi ? b.high > a.high : b.low < a.low) ? b : a)).timestamp;
  }
  return [chronDay(day), chronDay(day + 864e5)];
}
const chronNwN = sp => (sp ? sp.reduce((s, d) => s + (CHN.days.get(d) || 0), 0) : 0);
function chronNwGet(sp) {
  const k = sp.join('|');
  if (CHN.got.has(k)) return CHN.got.get(k);
  CHN.got.set(k, null);
  const topic = CHN.key;
  fetch(`/api/newslog?topic=${topic}&from=${sp[0]}&to=${sp[1]}`)
    .then(r => (r.ok ? r.json() : { days: [] }))
    .then(j => {
      if (CHN.key != topic) return;
      const items = (j.days || []).flatMap(d => d.items).sort((a, b) => (a.ts || 0) - (b.ts || 0));
      /* 界面语言的排前面 */
      CHN.got.set(k, [...items.filter(x => x.lang == EVO.lang), ...items.filter(x => x.lang != EVO.lang)]);
      if (hovI >= 0) $('#hov').innerHTML = hovHTML(hovI);
      if (CHSEL) evRedraw();
    })
    .catch(() => {});
  return null;
}
/* 当前品种、当前周期的转折，各带上对得上的条目（ev）和那一两天存了几条标题（nw）；只留有东西可看的 */
function chronCalc() {
  const D = chronOf(),
    z = C[tf];
  if (!D || !chronKey() || !z || !z.pv || !bars.length) return { turns: [], at: new Map() };
  const key = [cur.sym, cur.src, tf, bars.length, bars[0].timestamp, z.asof, CHN.key, CHN.days.size].join('|');
  if (chronMemo.key == key) return chronMemo;
  const turns = chronMatch(bars, chronTurns(bars, z.pv), D.items, tf)
    .map(t => {
      const sp = CHN.days.size ? chronNwSpan(t) : null;
      return { ...t, sp, nw: chronNwN(sp) };
    })
    .filter(t => t.ev.length || t.nw);
  return (chronMemo = { key, turns, at: new Map(turns.map(t => [t.i, t])) });
}
/* 图上的圆环（marks.js 的 fbChron）：高点画在最高价上面、低点画在最低价下面；有条目的环里带一个点，只有存下的标题的是空环 */
function chronMarks() {
  if (!chronOn()) return [];
  const color = chronSim() ? cssv('--mu') : cssv('--ac'),
    bg = cssv('--pn');
  return chronCalc().turns.map(t => ({
    name: 'fbChron',
    points: [{ timestamp: t.ts, value: t.p }],
    onClick: ovClick(() => hlChronTurn(t)),
    extendData: { color, bg, hi: t.hi, dot: t.ev.length ? 1 : 0, text: `g${t.ev.length}n${t.nw}` },
  }));
}
/* 悬停卡里的一段：这根K线是带圆环的转折时，写出条目（最多 3 条）和那一两天存下的标题（最多 4 条） */
function chronHover(i) {
  if (!chronOn()) return '';
  const t = chronCalc().at.get(i);
  if (!t) return '';
  const ev = t.ev.slice(0, 3),
    nw = t.nw ? chronNwGet(t.sp) : null;
  return `<div class="hs hch">${
    ev.length
      ? `<div class="chh">大事记 · 这个${t.hi ? '高点' : '低点'}${chronWin()}</div>${ev
          .map(
            x =>
              `<div class="chi"><b>${esc(x.t)}</b><div>${esc(x.s)}</div><div class="mu">${chronDate(x)} · ${esc([...new Set(x.src.map(s => s.n.replace(/（.*）$/, '')))].join('、'))}</div></div>`
          )
          .join('')}${t.ev.length > 3 ? `<div class="mu">另有 ${t.ev.length - 3} 条</div>` : ''}`
      : ''
  }${
    t.nw
      ? `<div class="chh">那两天存下的新闻标题 · ${t.nw} 条</div>${
          nw
            ? nw
                .slice(0, 4)
                .map(x => `<div class="chn">${esc(x.title)}<span class="mu"> ${esc(x.source)}</span></div>`)
                .join('')
            : '<div class="mu">在取…</div>'
        }`
      : ''
  }<div class="mu chf">当时的事和说法，不是原因。点圆环看来源。</div>${chronSim() ? `<div class="chw">${CHRON_SIM}</div>` : ''}</div>`;
}
/* 条目落在第几根K线上（一段日子的取开头那天）；不在已加载的K线范围里返回 -1 */
function chronBar(x) {
  const ts = chronTs(x.d);
  if (!bars.length || ts + 864e5 <= bars[0].timestamp || ts >= nxt(tf, bars[bars.length - 1].timestamp)) return -1;
  return barIdx(Math.max(ts, bars[0].timestamp));
}
/* 选中一条（清单里点一行，或点图上的圆环）：竖条标出那根K线并定位，再点一次取消。at：从圆环来的时候标转折那一根 */
function hlChron(x, fromChart, at) {
  if (!x) return;
  const key = 'g|' + x.d,
    i = at != null ? at : chronBar(x);
  if (hlSel === key) return clearHl();
  if (i < 0) return;
  clearHl();
  hlSel = key;
  hlTxt = `${x.t} · ${chronDate(x)}`;
  hlBands(bars[i].timestamp, bars[i].close);
  hlLoc = () => ensureVisible(i);
  const mv = hlLoc();
  markSel(fromChart);
  flashHl(mv);
}
function hlChronTurn(t) {
  CHSEL = t.nw ? { ts: t.ts, hi: t.hi, sp: t.sp } : null;
  if (t.ev.length) {
    if (hlSel === 'g|' + t.ev[0].d) CHSEL = null;
    hlChron(t.ev[0], 1, t.i);
  } else {
    /* 只有存下的标题：选中这根K线，清单最上面列出那两天的标题 */
    const key = 'g|n|' + t.ts;
    if (hlSel === key) {
      CHSEL = null;
      clearHl();
    } else {
      clearHl();
      hlSel = key;
      hlTxt = `${fmt(tf, t.ts)} 的${t.hi ? '高点' : '低点'} · 那两天存下的标题`;
      hlBands(t.ts, bars[t.i].close);
      hlLoc = () => ensureVisible(t.i);
      hlLoc();
      setTab('ev');
      const d = $('details.blk[data-b="chr"]');
      if (d) d.open = true;
      markSel();
    }
  }
  evRedraw();
}
/* “标注”菜单和清单标题上的开关：没有大事记的品种不显示这一项；15 分钟到 4 小时变淡、点了没反应 */
function chronSync() {
  const D = chronOf(),
    k = chronKey();
  document.querySelectorAll('[data-m="cg"],[data-mk="cg"]').forEach(b => {
    b.hidden = !D;
    b.classList.toggle('on', chronOn());
    b.classList.toggle('na', !k);
    b.title = !k ? '只在日线、周线、月线上有' : tf == '1d' ? '日线上默认不画，可以打开' : '';
  });
  ddCount();
}
/* 事件页的一块：从头到尾看这份清单（新的在前）。点一行在图上定位；带 ◉ 的是当前周期上落在某个转折附近、图上有圆环的 */
function chronBlock() {
  const D = chronOf();
  if (!D) return '';
  const k = chronKey(),
    on = new Set(chronOn() ? chronCalc().turns.flatMap(t => t.ev.map(x => x.d)) : []),
    sel = CHSEL && hlSel === 'g|n|' + CHSEL.ts ? CHSEL : null,
    got = sel ? chronNwGet(sel.sp) : null,
    link = s =>
      /^https:\/\//.test(s.u)
        ? `<a href="${esc(s.u)}" target="_blank" rel="noopener noreferrer">${esc(s.n)}</a>`
        : esc(s.n);
  let yr = '';
  const rows = [...D.items]
    .reverse()
    .map(x => {
      const y = x.d.slice(0, 4),
        go = chronBar(x) >= 0,
        head = y != yr ? `<div class="evday" data-key="gy|${y}">${y} 年</div>` : '';
      yr = y;
      return `${head}<div class="chr${go ? ' go' : ''}${hlSel === 'g|' + x.d ? ' on' : ''}" data-key="g|${x.d}" data-chr="${x.d}" title="${go ? '点一下在图上找到那一根K线，再点取消' : '不在已加载的K线范围里'}"><div class="r1"><span class="cd">${+x.d.slice(5, 7)}月${+x.d.slice(8)}日${x.e ? '起' : ''}</span>${on.has(x.d) ? '<span class="cm" title="当前周期上，它落在一个转折附近，图上有圆环">◉</span>' : ''}<b>${esc(x.t)}</b></div><div class="cs">${esc(x.s)}</div><div class="cl mu">来源：${x.src.map(link).join('、')}</div></div>`;
    })
    .join('');
  return blk(
    'chr',
    `${esc(D.name)} <span class="n">${D.items.length}</span>`,
    `<p class="note2 chnot">${CHRON_NOT}</p>${chronSim() ? `<div class="chw">${CHRON_SIM}</div>` : ''}${
      sel
        ? `<div class="chsel"><div class="chh">${fmt(tf, sel.ts)} 的${sel.hi ? '高点' : '低点'}：那两天（${sel.sp.join('、')}）存下的新闻标题</div>${
            got
              ? got
                  .slice(0, 30)
                  .map(x => {
                    const u = /^https?:\/\//i.test(x.link) ? x.link : '';
                    return `<a class="nwi" data-key="gn|${esc(x.id)}"${u ? ` href="${esc(u)}" target="_blank" rel="noopener noreferrer"` : ''}><div class="nt">${esc(x.title)}</div><div class="mu sm">${esc(x.source)}${x.ts ? ' · ' + fmt('1h', x.ts) : ''}</div></a>`;
                  })
                  .join('') + '<div class="mu sm">第三方 RSS 标题，未经核实；存下来只为了以后查得到当时在说什么。</div>'
              : '<div class="empty"><i class="spin"></i>在取…</div>'
          }</div>`
        : ''
    }${rows}
${more(
  '这份清单怎么来的',
  `近 5 年周线、月线级别转折附近的大事，一共 ${D.items.length} 条，宁少勿滥。图上的圆环：用和前高前低同一套算法找出当前周期的转折（${k ? chronWin().replace('内', '') + '以内' : '只在日线、周线、月线上'}有条目的才画，对不上的转折什么都不画）。来源链接在 ${esc(D.checked)} 逐个打开读过，标题和说法里的数字都在其中某一页上找得到；被网站挡住、读不到的来源没有用。发现哪条不对，改 web/js/chron-data.js。碰巧对上的机会不小：随便挑一周，前后一周内有条目的大约占三成（docs/SPEC.md 3.3.21）。`
)}`,
    `<button class="chip${chronOn() ? ' on' : ''}${k ? '' : ' na'}" data-mk="cg" title="${k ? '在图上显示/隐藏' : '只在日线、周线、月线上有'}"><svg width="18" height="9" viewBox="0 0 22 10">${SW.cg}</svg>图上标注</button>`,
    0
  );
}
