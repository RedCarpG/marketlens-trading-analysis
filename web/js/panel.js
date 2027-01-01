/* 周期矩阵与右侧面板 */
/* 右侧面板分四个标签页：分析 / 交易 / 事件（经济日历与新闻，见 events.js）/ 预警。每次刷新（实时约 300ms 一次）各页都重新生成 HTML，
   由 morph 只更新变化的部分（过渡动画、悬停、滚动位置都不受影响）；点击、勾选、块开合在 #pn 上统一委托处理 */
function matrix() {
  const el = $('#mx');
  if (cur.src == 'csv') {
    morph(el, '<div class="mu sm">CSV 导入为单一周期，不做多周期分析。</div>');
    morph($('#mxs'), '');
    return;
  }
  const f = v => (v == null ? '—' : v.toFixed(cur.p)),
    dc = d => (d > 0 ? 'var(--up)' : d < 0 ? 'var(--dn)' : 'var(--mu)');
  /* 顶栏“周期”按钮上：各周期方向的圆点（1M → 15m），当前周期加圈 */
  morph(
    $('#mxs'),
    [...TFS]
      .reverse()
      .filter(k => C[k] && C[k].a)
      .map(
        k => `<i class="${k == tf ? 'cur' : ''}" style="background:${dc(C[k].bias)}" title="${k} ${BT[C[k].bias]}"></i>`
      )
      .join('')
  );
  /* 前高/前低相对最新价：显示价格、形成时间、距最新价百分比；刚被突破/跌破的那个写在下面 */
  const now = bars.length ? bars[bars.length - 1].close : 0,
    pc = p => `${p > now ? '+' : ''}${((p / now - 1) * 100).toFixed(1)}%`,
    hc = (k, q, b, w) =>
      (q
        ? `${f(q.p)} <span class="mu">${fmt(k, q.ts)} · ${pc(q.p)}</span>`
        : `<span class="mu">近期${w == '突破' ? '新高' : '新低'}</span>`) +
      (b ? `<div class="mu">已${w} ${f(b.p)}</div>` : '');
  morph(
    el,
    `<table><tr><th>周期</th><th>层级</th><th>方向</th><th>前高</th><th>前低</th><th>最近信号</th><th>最后收盘K线</th></tr>${[
      ...TFS,
    ]
      .reverse()
      .map(k => {
        const x = C[k];
        if (!x)
          return `<tr data-f="${k}" class="${k == tf ? 'on' : ''}"><td>${k}</td><td>${ROLE[k]}</td><td colspan="5" class="mu">无数据</td></tr>`;
        if (!x.a)
          return `<tr data-f="${k}" class="${k == tf ? 'on' : ''}"><td>${k}</td><td>${ROLE[k]}</td><td colspan="5" class="mu">已收盘K线 ${x.n} 根，不足 60</td></tr>`;
        const r = prevHL(x, now),
          g = x.a.sigs[x.a.sigs.length - 1];
        return `<tr data-f="${k}" class="${k == tf ? 'on' : ''}"><td><b>${k}</b></td><td class="mu">${ROLE[k]}</td><td style="color:${dc(x.bias)}">${BT[x.bias]}${x.ok ? '' : ' <span class="mu">(参考)</span>'}</td><td>${hc(k, r.hi, r.hiB, '突破')}</td><td>${hc(k, r.lo, r.loB, '跌破')}</td>
<td>${g ? `<span style="color:${dc(g.dir)}">${g.dir > 0 ? '▲' : '▼'}</span> ${g.t} <span class="mu">${x.n - 1 - g.i} 根前</span>` : '<span class="mu">—</span>'}</td><td class="mu">${fmt(k, x.asof)}</td></tr>`;
      })
      .join('')}</table>`
  );
}
function refresh() {
  C[tf] = ctx(tf, bars);
  matrix();
  hdr();
  const m = analyzeMTF(tf, C, bars.length ? bars[bars.length - 1].close : null);
  drawMarks(m);
  evalAlerts(m);
  alOutcomes();
  if (m)
    m.t.a.sigs
      .filter(g => g.i === m.t.n - 1)
      .forEach(g => {
        const k = cur.sym + tf + g.ts + g.t;
        if (!seen.has(k)) {
          seen.add(k);
          Alerts.emit(g, { symbol: cur.sym, tf });
        }
      });
  morph(pane('an'), m ? anPanel(m) : '<div class="empty">已收盘K线不足 60 根，无法分析</div>');
  /* 宽屏：“位置”摘要在页面底部那一行（#sum），面板收着也看得见；窄屏在分析页最上面（anPanel 里） */
  morph($('#sum'), m && WIDE() ? posCard(m) : '');
  if (hasTr()) morph(pane('tr'), trPanel());
  morph(pane('ev'), evPanel());
  morph(pane('al'), alPanel());
  tabBadges();
  legend();
  nowMark();
}
/* 分析页（2026-11-29 重排，SPEC 3.3.20）：位置（posCard）→ 关键价位 → 价格行为情景（里面有规则评分和评分说明）→ 近期信号 → 关键数值 → 相关品种 → 期货持仓 → 交易时段 → AI 分析。
   第一眼只展开“位置”和“关键价位”，其余没点过的都收成一行标题 */
function anPanel(m) {
  const a = m.t.a,
    f = v => v.toFixed(cur.p),
    d = m.v,
    dc = d => (d > 0 ? 'var(--up)' : d < 0 ? 'var(--dn)' : 'var(--mu)'),
    vt = d > 0 ? '偏多' : d < 0 ? '偏空' : '观望',
    ch =
      m.chain
        .map(c => `<span class="cp" style="--c:${dc(c.d)}">${c.tf} ${c.t}</span><span class="ar">›</span>`)
        .join('') + `<span class="cp cur">${tf}</span>`,
    nw = bars[bars.length - 1].close,
    al = dir => (m.want ? `<span class="tag">${dir == m.want ? '顺大周期' : '逆大周期'}</span>` : ''),
    /* 价格行为情景：每个价位一张卡片；有仍有效的触发时显示入场/止损/目标，否则列出两个条件情景 */
    lvi = l => `${l.tfs.join('·')}${l.touch >= 3 ? ` · 挡回${l.touch}次` : ''}`,
    scn =
      m.sc
        .map(c => {
          const act = c.trigs.some(g => g.state == '已触发'),
            head =
              c.k == 'Z'
                ? `<div class="row"><b>价格位于区间 ${f(c.lo.p)} – ${f(c.hi.p)}</b><span class="mu sm">下沿 ${lvi(c.lo)}；上沿 ${lvi(c.hi)}</span></div>`
                : `<div class="row"><b style="color:${dc(c.k == 'S' ? 1 : -1)}">${c.k == 'S' ? '支撑' : '阻力'} ${f(c.lv.p)}</b><span class="mu sm">${lvi(c.lv)} · ${dAtr(c.lv.p - nw, a.a)}</span></div>`;
          const key = 'v|' + c.k + '|' + (c.k == 'Z' ? c.lo.p : c.lv.p);
          return `<div class="sc${act ? ' act' : ''}${hlSel === key ? ' on' : ''}" data-key="${key}" data-sc="${m.sc.indexOf(c)}" title="点击在图上标出并定位，再点取消">${head}${c.trigs
            .map(
              g => `<div><span style="color:${dc(g.dir)}">${g.dir > 0 ? '▲' : '▼'} ${g.kind}${g.dir > 0 ? '做多' : '做空'}</span><span class="tag">${g.state} · ${g.ago} 根前</span>${al(g.dir)}</div>
<div class="row sm"><span>入场 / 止损 / 目标</span><b>${f(g.entry)} / ${f(g.stop)} / ${f(g.tgt)}</b></div>
${g.trail != null && g.state == '已触发' ? `<div class="row sm"><span>移动止损（回撤 ${SC_DEF.trail} ATR）</span><b>${f(g.trail)}</b></div>` : ''}
<div class="mu sm">触发K线：${g.shape}；目标依据 ${g.tl ? g.tl.tfs.join('·') + ' 价位' : '2 倍风险'}；盈亏比 1:${g.rr.toFixed(1)}（未计成本）</div>`
            )
            .join('')}
${
  act
    ? ''
    : c.alt
        .filter(o => !o.off)
        .map(
          o =>
            `<div class="mu sm">· 若${o.c} → <span style="color:${dc(o.dir)}">${o.dir > 0 ? '做多' : '做空'}</span>，目标 ${o.t ? f(o.t.p) : '2 倍风险'}${al(o.dir)}</div>`
        )
        .join('') || `<div class="mu sm">· ${tf} 本周期价位，只作参考：情景只在更大周期的价位上触发</div>`
}</div>`;
        })
        .join('') || '<div class="empty">附近没有关键价位</div>',
    /* 关键价位：上方阻力从高到低、中间最新价、下方支撑从高到低。一行写得下：挡回次数写成“×N”（和图上的标签一样，悬停有说明） */
    ML = mainLv(m.L, nw, a.a, tf),
    up = edgeLv(m, nw),
    lvr = l =>
      `<div class="lvr${hlSel === 'l|' + l.p ? ' on' : ''}" data-key="l|${l.p}" data-lv="${l.p}" title="点击在图上标出并定位到最近一次触及，再点取消"><span class="d" style="background:${dc(l.side)}"></span><b style="color:${dc(l.side)}">${f(l.p)}</b><span class="mu sm" title="${l.touch >= 3 ? `被挡回 ${l.touch} 次` : l.from ? `${TFN[tf]}最近 150 根K线的范围里没有，借用更大周期最近的一条` : ''}">${l.side > 0 ? '支撑' : '阻力'} ${l.from ? '来自 ' : ''}${l.tfs.join('·')}${l.touch >= 3 ? ` ×${l.touch}` : ''}</span><span class="mu sm">${dAtr(l.p - nw, a.a)}</span></div>`,
    keys =
      [...ML.res, ...up.filter(l => l.side < 0)]
        .sort((u, v) => v.p - u.p)
        .map(lvr)
        .join('') +
      `<div class="lvnow" title="现价 ${f(nw)}">现价</div>` +
      [...ML.sup, ...up.filter(l => l.side > 0)]
        .sort((u, v) => v.p - u.p)
        .map(lvr)
        .join(''),
    sigs = a.sigs.slice(-8).reverse(),
    sgl =
      sigs
        .map(g => {
          const k = 's|' + g.ts + '|' + g.t;
          return `<div class="sg${hlSel === k ? ' on' : ''}" data-key="${k}" data-n="${a.sigs.indexOf(g)}" title="点击在图上定位，再点取消"><div class="r1"><span style="color:${dc(g.dir)}">${g.dir > 0 ? '▲' : '▼'}</span><span>${g.t}</span><span class="mu sm r">${fmt(tf, g.ts)}</span></div></div>`;
        })
        .join('') || '<div class="empty">暂无</div>';
  /* 规则评分：原来是页面最上面最大的一块（36px 的分数）。项目的定位是“不找进场信号”，回测里评分和情景都约 0R，
     所以降成“价格行为情景”块里的一行正文，评分说明跟在它下面（收着）。算法没动。想放回最上面，把 HERO_SCORE 改成 1 */
  /* 2026-12-30 用户定：以条件单为主，评分只作参考。所以这里只写分数，不写“偏多 / 观望 / 已触发”，免得和条件单说两种话 */
  const scoreRow = `<div class="scr" title="规则评分 0–100：本周期的信号分，加减大周期方向"><span class="mu">规则评分（参考）</span><b>${m.s}</b><span class="mu sm scd">本周期 ${a.s}，大周期方向 ${m.adj >= 0 ? '+' : ''}${m.adj}</span></div>
<div class="meter sm"><i style="left:${m.s}%"></i></div>
${m.why.length ? more(`评分怎么来的（${m.why.length} 条）`, `<ul class="why">${m.why.map(w => `<li>${w}</li>`).join('')}</ul>`) : ''}
<div class="mu sm scn0">适不适合入场以上面的条件单为准。回测里评分和情景都没有可靠优势，只当记录看。</div>`,
    hero = HERO_SCORE
      ? `<section class="hero">
<div class="hrow"><span class="lbl">入场时机评分</span><span class="tag">${m.st}</span></div>
<div class="big" style="color:${dc(d)}">${m.s}<small>${vt}</small></div>
<div class="meter"><i style="left:${m.s}%"></i></div>
<div class="mu sm">本周期 ${a.s}，大周期方向 ${m.adj >= 0 ? '+' : ''}${m.adj}</div>
<div class="lbl" style="margin-top:10px">多周期结论</div><div class="chain">${ch}</div>
${evRisk()}
</section>`
      : entCard(m) + (WIDE() ? '' : posCard(m));
  return `${hero}
${rgBlock()}
${blk('lv', `<span title="${tf} 和更大周期的价位，每行写着来自哪些周期">关键价位</span>`, keys, chip('far', '全画到图上'))}
${blk('sc', `价格行为情景 <span class="mu">${tf} · 评分供参考</span>`, scn + (HERO_SCORE ? '' : scoreRow), chip('pl', '图上') + '<button class="chip" id="btgo" title="用当前品种的历史K线回测情景、信号和评分（B）">回测</button>', 0)}
${HERO_SCORE && m.why.length ? blk('why', `评分说明 <span class="n">${m.why.length}</span>`, `<ul class="why">${m.why.map(w => `<li>${w}</li>`).join('')}</ul>`, '', 0) : ''}
${blk('sg', `近期信号 <span class="n">${sigs.length}</span>`, sgl, chip('ar', '图上'), 0)}
${blk('kv', `关键数值 <span class="mu">RSI、ATR、波动状态</span>`, `<div class="row"><span>RSI(14)</span><b>${a.rsi.toFixed(1)}</b></div><div class="row"><span>ATR(14)</span><b>${f(a.a)}</b></div>${volBlock()}${a.hv ? '' : '<div class="row"><span>成交量</span><b class="mu">无（放量项不计分）</b></div>'}`, '', 0)}
${relBlock()}
${cotBlock()}
${ssBlock()}
${aiBlock()}
<p class="disc">都由规则自动算出，回测没有发现可靠优势，不构成投资建议。</p>`;
}
/* 分析页最上面的“条件单”（2026-12-29，SPEC 3.3.23）：用户做中短期，打开页面最想知道“现在适不适合入场”，
   看法是先趋势、再位置、再K线信号，指标只作辅助。三项的判断在 core/summary.js 的 entryCheck，都是现有规则的结果，这里只管摆出来：
   顶上一排小格是日线 / 4 小时 / 1 小时（再加当前周期，如果不在这三个里）各满足几项，点一格切到那个周期；
   下面是当前周期的三项（点“位置”在图上标出那条价位，点“K线信号”定位到触发的那根K线）、辅助指标、规则算出的入场 / 止损 / 目标。
   只写满足几项，不写“可以买”；“3 / 3”下面紧跟着写明历史上凑齐后入场不比随便入场好，免得一看到满足就想进场 */
const ENT_TFS = ['1d', '4h', '1h'];
let entMemo = { k: '', at: 0, v: {} };
/* 别的周期各满足几项：用已经加载的K线按同一套规则算。实时报价每跳都会 refresh，这几个周期 5 秒内不重算 */
function entOthers(px) {
  const k = [cur.sym, cur.src, tf, Object.keys(C).join()].join('|'),
    now = Date.now();
  if (entMemo.k !== k || now - entMemo.at > 5000) {
    const v = {};
    ENT_TFS.filter(t => t != tf && C[t] && C[t].a).forEach(t => {
      try {
        v[t] = entryCheck({ tf: t, m: analyzeMTF(t, C, px), px });
      } catch (e) {
        v[t] = null;
      }
    });
    entMemo = { k, at: now, v };
  }
  return entMemo.v;
}
function entCard(m) {
  const px = bars[bars.length - 1].close,
    e = entryCheck({ tf, m, px }),
    f = v => v.toFixed(cur.p),
    a = m.t.a,
    oth = entOthers(px),
    tabs = [...TFS].reverse().filter(t => t == tf || ENT_TFS.includes(t)),
    { trend, place, candle } = e.steps,
    long = e.want >= 0,
    side = e.want ? (long ? '做多' : '做空') : '入场',
    lw = long ? '支撑' : '阻力',
    lv = place.lv,
    g = candle.trig,
    big = trend.chain.filter(c => c.d != null),
    chain = big.map(c => TFN[c.tf] + c.t).join('，'),
    head =
      e.n == 3
        ? '三项都满足'
        : !e.want
          ? '大周期没有方向，现在不看'
          : `满足 ${e.n} 项，${place.ok == 'no' ? '现在不看' : '还在等'}`,
    ic = { ok: '✓', wait: '等', no: '—' },
    step = (i, name, s, t, sub, attr = '') =>
      `<${attr ? 'button' : 'div'} class="est ${s.ok}"${attr}><span class="eic">${ic[s.ok]}</span><span class="etx"><span class="et"><small>${'①②③'[i]} ${name}</small>${t}</span><small class="es">${sub}</small></span></${attr ? 'button' : 'div'}>`,
    sci = g ? m.sc.findIndex(c => c.trigs.includes(g)) : -1,
    sck = sci >= 0 ? 'v|' + m.sc[sci].k + '|' + m.sc[sci].lv.p : '',
    aux = [
      `RSI ${a.rsi.toFixed(0)}${a.rsi > 70 ? ' 超买' : a.rsi < 30 ? ' 超卖' : ' 不超买不超卖'}`,
      a.e2 > a.e5 ? 'EMA20 在 EMA50 上方' : 'EMA20 在 EMA50 下方',
      ...(a.hv ? [] : ['没有成交量数据']),
      ...new Set(a.sigs.filter(s => s.i >= m.t.n - 3 && /RSI|MACD|布林|EMA/.test(s.t)).map(s => s.t)),
    ],
    pl = e.plan,
    /* 三个周期都取到了才写这一句，免得加载途中跳来跳去 */
    tfl = ENT_TFS.every(t => C[t]) ? tfLine(ENT_TFS.map(t => ({ tf: t, bias: C[t].bias, ok: !!(C[t].a && C[t].ok) }))) : '',
    cell = (k, v) => `<span><small>${k}</small><b>${v}</b></span>`;
  return `<section class="ent">
<div class="etabs">${tabs
    .map(t => {
      const x = t == tf ? e : oth[t],
        c = !x ? 'var(--bd)' : x.n == 3 ? 'var(--up)' : x.n ? 'var(--warn, #c98a1b)' : 'var(--bd)';
      return `<button class="etab${t == tf ? ' on' : ''}" data-etf="${t}" title="${TFN[t]}：${x ? `三项里满足 ${x.n} 项` : '还没有数据'}。点一下切到这个周期"><b>${x ? x.n + ' / 3' : '—'}</b><span><i style="background:${c}"></i>${TFN[t]}</span></button>`;
    })
    .join('')}</div>
${tfl ? `<p class="etl" title="按各周期的 EMA20 / EMA50 判断，只说方向。上面的“满足几项”还要看位置和K线信号">${tfl}</p>` : ''}
<div class="ehd"><span class="lbl">${TFN[tf]} · ${side}的条件</span></div>
<div class="ebig"><b>${e.n} / 3</b><span>${head}</span></div>
<p class="mu sm enote" title="黄金、比特币的日线、4 小时、1 小时回测，见 docs/BACKTEST.md 第 20 节">历史上三项凑齐后入场，不比随便入场好。当检查清单用，不是买卖建议。</p>
${step(0, '趋势', trend, trend.want ? `大周期${BT[trend.want]}` : trend.conflict ? '大周期互相打架' : '大周期没有方向', chain ? `${chain}。${trend.want ? `只看${side}的机会` : '先不做'}` : '没有更大周期的数据，只按本周期看')}
${step(
  1,
  '位置',
  place,
  !e.want
    ? '先等大周期有方向'
    : !lv
      ? `${long ? '下方' : '上方'}没有关键${lw}`
      : place.ok == 'ok'
        ? `回到${lw} ${f(lv.price)}`
        : `离${lw} ${f(lv.price)} 还有 ${dAtr(lv.price - px, a.a)}`,
  !e.want || !lv
    ? ''
    : `${lv.tfs.map(t => TFN[t]).join('、')}的价位${lv.touch >= 2 ? `，之前挡回 ${lv.touch} 次` : ''}${place.ok == 'ok' ? '' : '。等价格回来再看'}`,
  lv ? ` data-key="l|${lv.price}" data-lv="${lv.price}" title="点一下在图上标出这条价位"` : ''
)}
${step(
  2,
  'K线信号',
  candle,
  g
    ? `${g.shape}（${g.kind}）`
    : !e.want
      ? '—'
      : candle.ok == 'no'
        ? '价位到了再看'
        : long
          ? '等一根止跌K线'
          : '等一根滞涨K线',
  g
    ? `${g.ago ? g.ago + ' 根前' : '最近一根'}已收盘的${TFN[tf]}，图上圈出来了`
    : !e.want
      ? ''
      : `在价位上收出${long ? '长下影或看涨吞没' : '长上影或看跌吞没'}才算`,
  g && sci >= 0 ? ` data-key="${sck}" data-sc="${sci}" title="点一下定位到这根K线"` : ''
)}
<div class="eaux"><span class="lbl">指标 · 只作辅助，不计入上面三项</span><div>${aux.map(c => `<span>${c}</span>`).join('')}</div></div>
<div class="epl${pl ? '' : ' none'}" title="${pl ? '规则按触发的那根K线算出来的参考价：入场 = 那根K线的收盘，止损 = 它的极值或价位外 0.25 ATR，目标 = 下一个反向关键价位（不足 1 倍风险时用 2 倍风险）' : '三项都满足时，这里写规则算出的入场、止损、目标'}">${cell('入场参考', pl ? f(pl.entry) : '—')}${cell('止损', pl ? f(pl.stop) : '—')}${cell('目标', pl ? f(pl.tgt) : '—')}${cell('盈亏比', pl ? '1 : ' + pl.rr.toFixed(1) : '—')}</div>
</section>
`;
}
/* 分析页最上面的“位置”：只回答“价格现在在哪”——夹在哪两条关键价位之间、离各多远，各周期什么方向，下一个重要事件什么时候。
   数用 core/summary.js 的 describeState().facts（和 Cirra 说的那句摘要是同一份事实，不带评分和情景）。没有把那句话整段放上来：
   同样的数写成一句要六十来个字，这里排成一条刻度——两头是下方最近的支撑和上方最近的阻力，圆点是现价，点一头在图上标出那条价位 */
const HERO_SCORE = 0;
/* 某一侧没有关键价位时借来的那条（core/levels.js 的 upLv），最多上下各一条 */
function edgeLv(m, px) {
  const M = mainLv(m.L, px, m.t.a.a, tf);
  return [
    [M.sup, 1],
    [M.res, -1],
  ]
    .filter(([a]) => !a.length)
    .map(([, s]) => upLv(tf, C, px, s))
    .filter(Boolean);
}
/* 按价格找一条价位（列表、底部摘要点中的那条），借来的也算 */
const lvAt = p => lastM.L.find(l => l.p == p) || edgeLv(lastM, bars[bars.length - 1].close).find(l => l.p == p);
/* 距离：价格差在前，括号里是几个 ATR */
const dAtr = (d, atr) => `${Math.abs(d).toFixed(cur.p)}（${(Math.abs(d) / atr).toFixed(1)} ATR）`;
function posCard(m) {
  const px = bars[bars.length - 1].close,
    F = describeState({ name: cur.name, tf, C, m, px, dp: cur.p }).facts,
    f = v => v.toFixed(cur.p),
    dc = d => (d > 0 ? 'var(--up)' : d < 0 ? 'var(--dn)' : 'var(--mu)'),
    up = edgeLv(m, px),
    /* 这一侧没有时用借来的那条，写明来自哪个周期 */
    side = (l, s) => {
      const u = !l && up.find(q => q.side == s);
      return u ? { price: u.p, tfs: u.tfs, touch: 0, atr: Math.abs(u.p - px) / F.atr, from: u.from } : l;
    },
    lo = side(F.support, 1),
    hi = side(F.resistance, -1),
    at =
      lo && hi && hi.price > lo.price
        ? Math.min(97, Math.max(3, ((px - lo.price) / (hi.price - lo.price)) * 100))
        : lo
          ? 80
          : hi
            ? 20
            : 50,
    pct = l => ((Math.abs(l.price - px) / px) * 100).toFixed(2) + '%',
    /* 波动状态的短说法：和“关键数值”里那一句是同一个数（volState），只是写短。样本不到 20 根的不写 */
    v = volNow(),
    span = v && (v.full ? '一年里' : `已有 ${v.days >= 60 ? Math.round(v.days / 30) + ' 个月' : v.days + ' 天'}里`),
    vs =
      !v || v.n < 20
        ? null
        : [
            v.below == v.n
              ? `${span}最大`
              : !v.below
                ? `${span}最小`
                : `高于${span} ${Math.max(1, Math.min(99, v.pct))}% 的时候`,
            v.full ? '过去一年' : span.slice(0, -1),
          ],
    end = (l, side) =>
      l
        ? `<button class="pe ${side > 0 ? 'lo' : 'hi'}${hlSel === 'l|' + l.price ? ' on' : ''}" data-key="l|${l.price}" data-lv="${l.price}" title="${side > 0 ? '下方最近的支撑' : '上方最近的阻力'}（${l.tfs.join('·')}${l.touch >= 2 ? `，挡回 ${l.touch} 次` : ''}${l.from ? `，借自更大周期：${TFN[tf]}最近 150 根K线的范围里没有` : ''}）。离现价 ${pct(l)}。点一下在图上标出来"><small>${side > 0 ? '支撑' : '阻力'}</small><b style="color:${dc(side)}">${f(l.price)}</b><small>${l.atr <= 0.15 ? `就在附近 · 差 ${f(Math.abs(l.price - px))}` : `${side > 0 ? '下方' : '上方'} ${dAtr(l.price - px, F.atr)}`}${l.from ? ` · 来自 ${l.tfs.join('·')}` : ''}</small></button>`
        : `<span class="pe ${side > 0 ? 'lo' : 'hi'} none"><small>${side > 0 ? '支撑' : '阻力'}</small><b class="mu">—</b><small>${side > 0 ? '下方' : '上方'}没有算出来</small></span>`;
  return `<section class="pos">
<div class="hrow phd"><span class="lbl">位置</span><span class="mu sm" title="ATR：${TFN[tf]}一根K线平常的波动，下面的距离都拿它当尺子。${vs ? '后半句是它和' + vs[1] + '的 ATR 比，只说波动大小，不说方向' : ''}"><span>${TFN[tf]} · ATR ${f(F.atr)}</span>${vs ? `<span>${vs[0]}</span>` : ''}</span></div>
<div class="prg${lo ? '' : ' nolo'}${hi ? '' : ' nohi'}" title="圆点是现价 ${f(px)}，两头是下方最近的支撑和上方最近的阻力"><i style="left:${at.toFixed(1)}%"></i></div>
<div class="pes">${end(lo, 1)}${end(hi, -1)}</div>
${posMine(px, F.atr)}
<div class="prow ptw"><span class="pk" title="按 EMA20 / EMA50 判断，图上默认画着这两条">各周期方向</span><span class="ptr">${F.trend.map(t => `<span${t.tf == tf ? ' class="cur"' : ''}><i style="background:${t.bias == null ? 'var(--bd)' : dc(t.bias)}"></i>${TFN[t.tf]} ${t.bias == null ? '数据不足' : BT[t.bias]}</span>`).join('')}</span></div>
${evNext()}
</section>`;
}
/* “位置”里的“我的持仓”一行：有持仓才出现。方向、开仓价，现价离止损、止盈各几个 ATR（当前周期的 ATR）；没设的照实写。
   不写金额盈亏（图上的标签和交易页有）。几笔持仓时写最近开的那一笔，后面加“等 N 笔”。点它去交易页 */
function posMine(px, atr) {
  if (!hasTr() || !TR || TR.sym !== cur.sym || !TR.open.length) return '';
  const p = [...TR.open].sort((a, b) => b.openTs - a.openTs)[0],
    n = TR.open.length,
    d = (v, w) => (v > 0 ? `离${w} ${dAtr(v - px, atr)}` : `没设${w}`);
  return `<div class="prow pev pmy" data-go="tr" title="点一下看交易页"><span class="pk">我的持仓</span><span class="pv"><b><span style="color:var(${p.isBuy ? '--tb' : '--ts'})">${p.isBuy ? '多' : '空'}</span> @${p.openRate.toFixed(cur.p)}${n > 1 ? ` 等 ${n} 笔` : ''}</b><small>${d(p.sl, '止损')} · ${d(p.tp, '止盈')}</small></span></div>`;
}
/* 波动状态（分析页“关键数值”里，ATR 那一行下面）：当前周期的 ATR(14) 在过去一年里排在什么位置，一句事实 + 一条刻度 + 收起来的“怎么比的”。
   计算在 core/context.js 的 volState；已收盘K线没变就不重算 */
let volMemo = { k: '', v: null };
function volNow() {
  const b = closed(tf, bars),
    k = [cur.sym, cur.src, tf, b.length, b.length ? b[b.length - 1].timestamp : 0].join('|');
  if (volMemo.k !== k) volMemo = { k, v: volState(b) };
  return volMemo.v;
}
function volBlock() {
  const v = volNow();
  if (!v) return '<div class="volst"><div class="mu sm">波动状态：已收盘K线太少，排不了位</div></div>';
  return `<div class="volst"><div class="vt">${volText(v, { T: tf, dp: cur.p })}</div>
<div class="vbar" title="左边是最小，右边是最大"><i style="left:${((v.below / v.n) * 100).toFixed(1)}%"></i></div>
${more('怎么比的', `和它之前 ${v.n} 根已收盘K线（${fmt(tf, v.from)} 起）的 ATR(14) 比，其中 ${v.below} 根比它小。只说波动大小，不说方向。`)}</div>`;
}
/* 接下来大概走多远（SPEC 3.3.28）：之后 1 小时、4 小时、5 小时，八成的时候价格不会走出的范围，和倒回去照做一遍的命中数。
   计算在 core/range.js；看哪个周期这一块都一样，图上的框只在 1 小时周期画（4 小时只看一根，框和那根K线重在一起，看不出来）。已收盘K线没变就不重算 */
let rgMemo = {};
function rgAll() {
  if (cur.src == 'csv') return [];
  return Object.keys(RG_OK).flatMap(T => {
    if (!ALL[T] || !ALL[T].length) return [];
    const b = closed(T, ALL[T]),
      k = [cur.sym, cur.src, b.length, b.length ? b[b.length - 1].timestamp + ':' + b[b.length - 1].close : 0].join('|');
    if (!rgMemo[T] || rgMemo[T].k !== k) rgMemo[T] = { k, v: rgNow(b, T) };
    return rgMemo[T].v.filter(r => r.end > Date.now()); // 早该有新K线了却没有的，不拿旧的充数
  });
}
function rgBlock() {
  const rs = rgAll().sort((a, b) => a.end - b.end || a.h - b.h);
  if (!rs.length) return '';
  const f = v => v.toFixed(cur.p),
    now = Date.now(),
    t = ts => (new Date(ts).toDateString() == new Date(now).toDateString() ? evTime(ts) : fmt('1h', ts)),
    rows = rs
      .map(r => {
        const seen = ALL[r.tf].slice(r.i + 1),
          out = seen.some(b => b.high > r.px + r.r80)
            ? '已经走到上面去了'
            : seen.some(b => b.low < r.px - r.r80)
              ? '已经走到下面去了'
              : '';
        return `<div class="rgr" title="从上一根${TFN[r.tf]}K线的收盘 ${f(r.px)} 算起，上下各 ${f(r.r80)}"><span class="rn"><b>${t(r.end)} 前</b><small>${r.h == 1 ? `这一根 ${TFN[r.tf]}K线` : `之后 ${r.h} 根 ${TFN[r.tf]}K线`}</small></span><span class="rv"><b>${f(r.px - r.r80)} – ${f(r.px + r.r80)}</b><small>${out ? `<em>${out}</em>` : `一半的时候不超过 ±${f(r.r50)}`}</small></span></div>`;
      })
      .join(''),
    end = Math.max(...rs.map(r => r.end)),
    ev = ((typeof EV != 'undefined' && EV && EV.events) || []).filter(e => evHot(e) && e.ts > now && e.ts < end).sort((a, b) => a.ts - b.ts)[0];
  return blk(
    'rg',
    `接下来大概走多远 <span class="mu">八成的时候在这之间</span>`,
    `${rows}
${ev ? `<div class="rgw">${evTime(ev.ts)} 公布${esc(evName(ev))}，可能走得比这远</div>` : ''}
<div class="mu sm">只说能走多远，不说往哪边走。</div>
${more('准不准、怎么算的', `倒回去用同一个办法逐次照做：${rs.map(r => `${r.h} 根 ${TFN[r.tf]}K线，${r.hn} 次里 ${r.hit} 次在范围内（${Math.round((r.hit / r.hn) * 100)}%）`).join('；')}。<br>先看最近波动多大，再按钟点调整（同一个钟点平常有多活跃），宽窄用这个品种自己最近的结果定。范围算的是最高和最低都没走出去，没把公布数据算进去。另外六个品种上检验过，比只看 ATR 准；日线没过检验，所以不写。`)}`,
    tf == '1h' ? chip('rg', '图上') : ''
  );
}
/* 交易时段（分析页最下面一块）：现在是哪个时段、各时段平常的波幅。时段按 UTC 划分（core/context.js 的 SESS）。
   波幅用已加载的 1 小时K线算（没有时用 15 分钟）：每天每个时段里最高价减最低价，再取平均；旁边写它相当于几个日线 ATR。
   看哪个周期这一块都在；图上的底色只在 15 分钟、1 小时周期画 */
let ssMemo = { k: '', v: null };
function ssBlock() {
  const T = cur.src == 'csv' ? null : ['1h', '15m'].find(k => ALL[k] && ALL[k].length);
  if (!T) return '';
  const b = closed(T, ALL[T]),
    k = [cur.sym, cur.src, T, b.length, b.length ? b[b.length - 1].timestamp : 0].join('|');
  if (ssMemo.k !== k) ssMemo = { k, v: sessStats(b, T) };
  const st = ssMemo.v,
    f = v => v.toFixed(cur.p),
    da = C['1d'] && C['1d'].a ? C['1d'].a.a : null,
    now = Date.now(),
    /* 本机时间的几点：按今天算（夏令时跟着变）；整点只写点数，差半小时的时区写出分钟 */
    lh = h => {
      const d = new Date(new Date(now).setUTCHours(h % 24, 0, 0, 0));
      return d.getHours() + (d.getMinutes() ? ':' + String(d.getMinutes()).padStart(2, '0') : '');
    },
    cs = SESS.find(s => s.k == sessOf(now)),
    rows = st.rows
      .map(r => {
        const s = SESS.find(q => q.k == r.k);
        return `<div class="ssr${cs.k == r.k ? ' now' : ''}"><i class="d" style="background:${SESSC[r.k]}"></i><span class="sn"><b>${s.n}</b><small>UTC ${s.from}–${s.to} 点 · 本机 ${lh(s.from)}–${lh(s.to)} 点</small></span>${
          r.n
            ? `<span class="sv" title="${r.n} 天的平均"><b>${f(r.avg)}</b><small>${da ? (r.avg / da).toFixed(2) + ' 个日线 ATR' : r.n + ' 天'}</small></span>`
            : '<span class="sv mu sm">没有够整段的K线</span>'
        }</div>`;
      })
      .join('');
  return blk(
    'ss',
    `交易时段 <span class="mu">平常的波幅</span>`,
    `<div class="mu sm ssn">现在是${cs.n}（UTC ${new Date(now).toISOString().slice(11, 16)}）</div>${rows}
${SESS_TFS.includes(tf) ? '' : `<div class="mu sm ssn">图上的底色只在 15 分钟、1 小时周期画，${tf} 周期不画。</div>`}
${more('怎么算的', `波幅 = 一个时段里最高价减最低价，对已加载的 ${TFN[T]}K线里的 ${st.days} 天（${fmt('1d', st.from)} 起）取平均，单位是价格${da ? `；旁边是它相当于几个日线 ATR（现在的日线 ATR ${f(da)}）` : ''}。还没走完的时段、K线不到一半的时段不算。`)}`,
    chip('ss', '图上')
  );
}
/* 预警页（2026-11-27 重排，常看的在上、设置在下）：总开关 → 我画的线 → 预警记录 → 提醒哪几类（默认收着，里面有通知权限状态）→ Cirra 播报 */
function alPanel() {
  const how = alHow(),
    opt = (k, t, s) =>
      `<label class="opt"><span class="ot">${t}<small>${s}</small></span><input type="checkbox" class="sw" data-al="${k}"${AL[k] ? ' checked' : ''}></label>`,
    /* 我画的线：输入价格或在图上点一下加一条，每条写出离现价几个 ATR，✕ 删掉 */
    nw = bars.length ? bars[bars.length - 1].close : null,
    atr = lastM ? lastM.t.a.a : null,
    lines = cur.src == 'csv' ? [] : myLines(),
    mls =
      cur.src == 'csv'
        ? ''
        : blk(
            'mls',
            `我画的线 <span class="n">${lines.length}</span>`,
            `<div class="mla"><input id="mlp" type="number" step="any" min="0" inputmode="decimal" placeholder="输入价格" aria-label="要加的线的价格"><button class="chip" id="mlb">加一条</button><button class="chip${mlPick ? ' on' : ''}" id="mlk" title="点一下这里，再到K线图上点要加线的价位；也可以按住 Alt 直接点图">${mlPick ? '到图上点一下…' : '在图上点'}</button></div>
${
  lines
    .map(
      l =>
        `<div class="mlr"><i class="d"></i><b>${l.p.toFixed(cur.p)}</b><span class="mu sm">${
          nw == null
            ? ''
            : `现价${l.p > nw ? '上方' : l.p < nw ? '下方' : '就在这'}${atr ? ` · ${dAtr(l.p - nw, atr)}` : ''}`
        }</span><button class="mlx" data-mlx="${l.id}" title="删掉这条线">✕</button></div>`
    )
    .join('') || `<div class="empty">${cur.sym} 还没有自己画的线</div>`
}
${more('什么时候响', '按品种记在这个浏览器里，换周期也在。价格走到线的 ±0.15 ATR（按当前周期的 ATR）时提醒一次，离开 0.5 ATR 以后再回来才会再提醒；加线时价格已经在线上的，这一次不提醒。预警关着时线照样画，只是不响；也可以按住 Alt 直接在图上点。')}`
          ),
    /* 预警记录：按类型筛，价位类的补一句之后怎样了 */
    tys = Object.keys(AL_TY).filter(k => alLog.some(r => r.ty == k)),
    flt = alF != 'all' && tys.includes(alF) ? alF : 'all',
    recs = flt == 'all' ? alLog : alLog.filter(r => r.ty == flt),
    os = outcomeStats(alLog),
    dt = t =>
      new Date(t).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    lg =
      recs
        .slice(0, alShow)
        .map(r => {
          const o = r.o ? { st: r.o, k: r.ok, both: r.ob } : alWait[r.id],
            ot = r.lp != null ? outcomeText(r, o) : '';
          return `<div class="lg k-${r.kind}"><span class="mu lgm"><span>${dt(r.t)} · ${esc(r.sym)} ${esc(r.tf)} · ${AL_TY[r.ty]}</span>${r.px != null ? `<span>当时 ${r.px.toFixed(r.dp)}</span>` : ''}</span>${esc(r.text)}${ot ? `<span class="lgo o-${o.st}">${ot}</span>` : ''}</div>`;
        })
        .join('') || `<div class="empty">${alLog.length ? '这一类还没有' : '还没有响过'}</div>`,
    alb =
      (tys.length > 1
        ? `<div class="alf"><button class="chip${flt == 'all' ? ' on' : ''}" data-alf="all">全部 ${alLog.length}</button>${tys.map(k => `<button class="chip${flt == k ? ' on' : ''}" data-alf="${k}">${AL_TY[k]} ${alLog.filter(r => r.ty == k).length}</button>`).join('')}</div>`
        : '') +
      lg +
      (recs.length > alShow
        ? `<button class="chip almore" id="almore">再看 ${Math.min(50, recs.length - alShow)} 条（共 ${recs.length} 条）</button>`
        : '') +
      (os.n
        ? `<div class="lgs">价位类 ${os.n} 条：被挡回 <b>${os.bounce}</b> · 穿过去 <b>${os.brk}</b> · 未定 <b>${os.open}</b>${os.none ? ` · 没结论 <b>${os.none}</b>` : ''}</div>`
        : '') +
      (alLog.length
        ? more(
            '怎么判定的、存在哪',
            `价位类（关键价位、我画的线）看响了以后的 10 根已收盘K线：先往回走 1 个 ATR 算被挡回，先穿过价位 1 个 ATR 算穿过去，都没到是未定。距离从价位算起，ATR 用响的那一刻的。没结论的是还在看，或者那段K线现在没加载、对不上。条数少时看不出规律。<br>记录存在这个浏览器里，最多留 ${AL_MAX} 条，不上传。`
          )
        : ''),
    /* 提醒哪几类：设置一类，默认收着，标题上写开着几项 */
    kinds = ['en', 'lv', 'ml', 'sc', 'sl', 'ck', 'ev'],
    alo = blk(
      'alo',
      `提醒哪几类 <span class="mu">开着 ${kinds.filter(k => AL[k]).length} / ${kinds.length}</span>`,
      `<div class="opts">${opt('en', '入场条件凑齐', `条件单的三项（趋势、位置、K线信号）都满足时。日线、4 小时、1 小时一起看，同一次触发只提醒一次`)}${opt('lv', '到达关键价位', '价格进入关键价位 ±0.15 ATR')}${opt('ml', '我画的线', '价格进入我画的线 ±0.15 ATR。交给 Cirra 时算在“关键价位”那一项里')}${opt('sc', '情景触发 / 失效', '价格行为情景状态变化')}${opt('sl', '接近我的止损 / 止盈', '距离 0.5 ATR 以内（eToro 持仓）')}${opt('ck', '开仓体检', '新开一笔时对照我的守则，说哪几条没守（eToro 持仓，每分钟看一次；守则在交易页定）')}${opt('ev', '重要经济事件', `${ccyOf().join(' / ')} 高影响事件公布前 30 / 5 分钟；BLS 公布新的非农、CPI 时（需本地代理）`)}</div>
<div class="note2">只监控当前品种；价位、情景、止损止盈只看当前周期。需保持页面打开（放在后台标签页、最小化都行）；开启后自动连接实时行情。</div>`,
      '',
      0
    );
  return `<div class="alh"><div><b>价格预警</b><div class="mu sm">${AL.on ? `<span class="lvd"></span>监控中 · ${cur.sym} · ${tf}` : '未开启'}</div>
<div class="sm alhow${how.warn ? ' warn' : ' mu'}">怎么提醒：${how.text}</div>${alTry ? `<div class="mu sm">${alTry}</div>` : ''}</div>
<button class="chip" id="altry" title="现在就弹一条，看看提醒长什么样、收不收得到">试一次</button>
<button class="swb${AL.on ? ' on' : ''}" data-al-on role="switch" aria-checked="${!!AL.on}" title="${AL.on ? '关闭预警' : '开启预警'}"></button></div>
${mls}
${blk('all', `预警记录 <span class="n">${alLog.length}</span>`, alb, alLog.length ? `<button class="chip" id="alclr" title="清空全部预警记录">${Date.now() - alClr < 4000 ? '再点一次清空' : '清空'}</button>` : '')}
${alo}
${ciPanel()}`;
}
/* 右侧可折叠块：标题右侧放该块对应的图上标注开关；开合状态记在本地，默认展开 */
let BLK = LS.get('blk', {});
const chip = (k, label) =>
  `<button class="chip${MK[k] ? ' on' : ''}" data-mk="${k}" title="在图上显示/隐藏"><svg width="18" height="9" viewBox="0 0 22 10">${SW[k]}</svg>${label}</button>`;
/* def：没点过时是开着（1）还是收着（0）。设置一类的块默认收着，常看的默认开着。
   分析页除了“关键价位”都默认收着（BLK_OFF），第一眼只有“位置”和“关键价位”是展开的 */
const BLK_OFF = new Set(['sc', 'why', 'sg', 'kv', 'rel', 'cot', 'ss', 'ai']);
const blk = (id, title, body, tools = '', def = BLK_OFF.has(id) ? 0 : 1) =>
  `<details class="blk" data-b="${id}"${(BLK[id] ?? def) ? ' open' : ''}><summary><span class="bt">${title}</span><span class="btools">${tools}</span></summary><div class="bb">${body}</div></details>`;
/* 收起来的说明：口径、怎么算的这类话平时不占地方，点一下那行小字才展开（开合不记，刷新页面后收回去） */
const more = (sum, html) => `<details class="more"><summary>${sum}</summary><div class="note2">${html}</div></details>`;
/* 切换某类图上标注：顶栏“标注”菜单和块内开关共用，保持同步 */
function setMK(k) {
  if (hlSel && (((k == 'tr' || k == 'trc') && hlSel[0] != 's') || ((k == 'ar' || k == 'at') && hlSel[0] == 's')))
    clearHl(); // 避免与高亮时临时画出的图形重复
  MK[k] = MK[k] ? 0 : 1;
  LS.set('marks', MK);
  document.querySelectorAll(`[data-m="${k}"],[data-mk="${k}"]`).forEach(b => b.classList.toggle('on', !!MK[k]));
  drawMarks(lastM);
  ddCount();
}

/* ===== 标签页 ===== */
/* TAB 为当前页（记在本地）；alNew 为不在预警页时新出现的预警数，切到预警页清零 */
let TAB = LS.get('pnTab', 'an'),
  alNew = 0;
const pane = k => $(`#pn .tabp[data-p="${k}"]`);
function setTab(k, save = 1) {
  if (k == 'tr' && !hasTr()) k = 'an';
  /* 几页共用一个滚动区：换页从头看起，不停在上一页滚到的地方 */
  if (k != TAB) $('#pn').scrollTop = 0;
  TAB = k;
  if (save) LS.set('pnTab', k);
  if (k == 'al') alNew = 0;
  if (k == 'ev') loadNews();
  /* 面板标签和收起后图标条上的同一页一起高亮 */
  document.querySelectorAll('[data-tab]').forEach(b => b.classList.toggle('on', b.dataset.tab == k));
  document.querySelectorAll('#pn .tabp').forEach(p => p.classList.toggle('on', p.dataset.p == k));
  tabBadges();
}
/* 标签上的徽标：交易 = 当前持仓笔数；事件 = 24 小时内相关货币的高影响事件数；预警 = 未读条数，开着且无未读时为呼吸圆点。CSV 隐藏“交易” */
function tabBadges() {
  const et = hasTr(),
    n = TR && TR.sym === cur.sym ? TR.open.length : 0;
  document.querySelectorAll('[data-tab="tr"]').forEach(b => {
    b.hidden = !et;
    b.querySelector('.bdg').textContent = n || '';
  });
  if (!et && TAB == 'tr') return setTab('an', 0);
  document.querySelectorAll('[data-tab="ev"] .bdg').forEach(b => (b.textContent = evSoon() || ''));
  document.querySelectorAll('[data-tab="al"] .bdg').forEach(b => {
    b.textContent = alNew || '';
    b.classList.toggle('live', !!AL.on);
  });
  segInd($('#pnt'));
}
/* 本页的块：有展开的就全部收起，否则全部展开（开合状态由 toggle 事件记下） */
function foldAll() {
  const ds = [...pane(TAB).querySelectorAll('details.blk')],
    o = !ds.some(d => d.open);
  ds.forEach(d => (d.open = o));
}
function initPanel() {
  const el = $('#pn');
  el.addEventListener('click', e => {
    const q = s => e.target.closest(s);
    let x;
    if ((x = q('[data-tab]'))) return setTab(x.dataset.tab);
    if ((x = q('[data-go]'))) return setTab(x.dataset.go);
    if (q('#fold')) return foldAll();
    if (q('#pcol')) return setPcol(1);
    /* 块标题里的按钮：只做自己的事，不触发块的开合 */
    if ((x = q('[data-mk]'))) {
      e.preventDefault();
      return setMK(x.dataset.mk);
    }
    if (q('[data-al-on]')) return setAlertsOn(!AL.on);
    /* 我画的线、预警记录（alerts.js） */
    if (q('#mlb')) return mlAddInput();
    if (q('#mlk')) return mlPickOn(!mlPick);
    if ((x = q('[data-mlx]'))) return mlDel(x.dataset.mlx);
    if (q('#alclr')) {
      e.preventDefault();
      return alClear();
    }
    if ((x = q('[data-alf]'))) {
      alF = x.dataset.alf;
      alShow = 30;
      return alRedraw();
    }
    if (q('#almore')) {
      alShow += 50;
      return alRedraw();
    }
    if (q('[data-ci-on]')) return setCiOn(!CI.on);
    if (q('#altry')) return alTest();
    if (q('#cit')) return ciTest();
    if (q('#trr')) return loadTrades();
    if ((x = q('[data-trccy]'))) return x.disabled || setTrCcy(x.dataset.trccy);
    if (q('#trv')) return openReview();
    /* 守则、日记、体检（journal.js）：先于下面“点一行在图上定位” */
    if (q('#trg') || q('[data-jn-rules]')) return jnOpen('rules');
    if ((x = q('[data-jn]') || q('.ckl'))) {
      const row = x.closest('.sg'),
        t = row && TR && (row.dataset.tro != null ? TR.open[+row.dataset.tro] : TR.closed[+row.dataset.trc]);
      return t && jnOpen('note', t);
    }
    if (q('#btgo')) return openBacktest();
    if (q('#evr')) return loadEvents(), loadNews(1);
    if (q('#aia')) return aiAsk();
    if (q('#aic')) return aiCopy();
    if (q('#aiv')) return aiView();
    if ((x = q('[data-evo]'))) return setEvOpt(x.dataset.evo, x.dataset.v);
    if ((x = q('.evr[data-ev]'))) return hlEvent(EV && EV.events && EV.events.find(e => e.id == x.dataset.ev));
    if ((x = q('.sg[data-n]'))) return lastM && hlSig(lastM.t.a.sigs[+x.dataset.n]);
    if ((x = q('.etab[data-etf]'))) return setTf(x.dataset.etf);
    if ((x = q('.lvr[data-lv],.pe[data-lv],.est[data-lv]')))
      return lastM && hlLevel(lvAt(+x.dataset.lv));
    if ((x = q('.sc[data-sc],.est[data-sc]'))) return lastM && hlScene(lastM.sc[+x.dataset.sc]);
    if ((x = q('.sg[data-trc]'))) return hlTrade(TR.closed[+x.dataset.trc], x.dataset.key);
    if ((x = q('.sg[data-tro]'))) return hlTrade(TR.open[+x.dataset.tro], x.dataset.key);
  });
  el.addEventListener('change', e => {
    const c = e.target;
    /* Cirra 播报的四个勾选 */
    if (c.dataset.ci) {
      CI[c.dataset.ci] = c.checked ? 1 : 0;
      LS.set('cirra', CI);
      return;
    }
    /* 持仓看守的两个开关：存在代理那边（cirra.js） */
    if (c.dataset.cie) return ciEntSet(c.checked);
    if (c.dataset.cip) return ciPosSet(c.dataset.cip, c.checked);
    if (!c.dataset.al) return;
    AL[c.dataset.al] = c.checked ? 1 : 0;
    LS.set('alerts', AL);
    alKey = '';
  });
  /* 我画的线：输入框里按回车就加 */
  el.addEventListener('keydown', e => {
    if (e.key == 'Enter' && e.target.id == 'mlp') mlAddInput();
  });
  /* 块的开合记在本地；toggle 不冒泡，在捕获阶段统一接收 */
  el.addEventListener(
    'toggle',
    e => {
      const d = e.target;
      if (!d.matches('details.blk')) return;
      BLK[d.dataset.b] = d.open ? 1 : 0;
      LS.set('blk', BLK);
    },
    true
  );
  /* 底部摘要：点支撑 / 阻力在图上标出来；点“我的持仓”“下一个重要事件”展开面板到那一页 */
  $('#sum').addEventListener('click', e => {
    let x;
    if ((x = e.target.closest('.pe[data-lv]'))) return lastM && hlLevel(lvAt(+x.dataset.lv));
    if ((x = e.target.closest('[data-go]'))) {
      setPcol(0);
      setTab(x.dataset.go);
    }
  });
  /* 周期矩阵在顶栏下拉里：点一行切换周期并收起 */
  $('#mx').addEventListener('click', e => {
    const r = e.target.closest('tr[data-f]');
    if (!r) return;
    document.querySelectorAll('.dd.open').forEach(x => x.classList.remove('open'));
    setTf(r.dataset.f);
  });
  setTab(TAB, 0);
}
