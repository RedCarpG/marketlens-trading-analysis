/* 图上标注：自定义图形注册、单笔交易图形、整体标注绘制 */
/* ===== 图上标注：多周期支撑阻力线、重要信号箭头、参考计划线 ===== */
const SHORT = {
  'EMA20 上穿 EMA50（金叉）': '金叉',
  'EMA20 下穿 EMA50（死叉）': '死叉',
  'MACD 柱由负转正': 'MACD转正',
  'MACD 柱由正转负': 'MACD转负',
  'RSI 自超卖区回升': 'RSI回升',
  'RSI 自超买区回落': 'RSI回落',
  看涨吞没: '看涨吞没',
  看跌吞没: '看跌吞没',
  '锤子线（下影长）': '锤子线',
  '射击之星（上影长）': '射击之星',
  收盘突破布林上轨: '破上轨',
  收盘跌破布林下轨: '破下轨',
};
const KEYSIG = new Set(['金叉', '死叉', '破上轨', '破下轨']); // 这几类总是标出；其余信号只在靠近关键价位时标出
/* “标注”菜单里的各项，按“离‘价格在哪’多近”排：前两组默认开着的是 sr、tr、ar、ev，其余默认关 */
const MKN = {
  sr: '最近的支撑阻力',
  far: '其余的价位',
  hl: '前高前低',
  tr: '我的持仓',
  trc: '已平仓的交易',
  ar: '信号箭头',
  at: '信号的字',
  pl: '情景',
  en: '入场条件',
  ev: '经济事件',
  ss: '交易时段',
  rg: '接下来大概走多远',
};
/* 交易时段底色的三种颜色（亚洲 / 欧洲 / 美国），面板里“交易时段”块的圆点也用；和涨跌色、交易的蓝橙都错开 */
const SESSC = { asia: '#6f7ce8', eu: '#2fa8c2', us: '#d49a3a' };
/* “标注”菜单里每个开关前的小图例，与图上画法一致 */
const SW = {
  hl: '<path d="M5 5h17" style="stroke:var(--dn);stroke-dasharray:1.5 3;stroke-width:1.5"/><path d="M5 1l3 4-3 4-3-4z" style="fill:var(--dn)"/>',
  sr: '<rect y="2" width="22" height="6" style="fill:var(--up);opacity:.25"/><path d="M0 5h22" style="stroke:var(--up);stroke-width:1.5"/>',
  far: '<path d="M0 2h22M0 8h22" style="stroke:var(--up);stroke-width:1;opacity:.6"/>',
  ar: '<path d="M6 2l4 7H2z" style="fill:var(--up)"/><path d="M16 8l4-7h-8z" style="fill:var(--dn)"/>',
  at: '<path d="M4 2l3 6H1z" style="fill:var(--up)"/><path d="M10 4h11M10 7.5h7" style="stroke:var(--mu);stroke-width:1.4"/>',
  trc: '<path d="M3 8l12-5" style="stroke:var(--dn);stroke-width:1.5"/><circle cx="17" cy="2.6" r="2.2" style="fill:none;stroke:var(--dn);stroke-width:1.5"/><path d="M3 3l3 5H0z" style="fill:var(--ts)"/>',
  en: '<rect x="8" y="0.75" width="6" height="8.5" rx="3" style="fill:none;stroke:var(--tx);stroke-width:1.5"/><path d="M11 3v4" style="stroke:var(--up);stroke-width:2"/>',
  pl: '<rect x="1" width="21" height="5" style="fill:var(--up);opacity:.5"/><rect x="1" y="5" width="21" height="5" style="fill:var(--dn);opacity:.5"/><path d="M1 5h21" style="stroke:var(--ac);stroke-width:1.5"/>',
  tr: '<path d="M5 2l4 7H1z" style="fill:var(--tb)"/><path d="M7 5h15" style="stroke:var(--tb);stroke-width:2"/>',
  ev: '<path d="M8 0v10" style="stroke:var(--mu);stroke-dasharray:1.5 2;stroke-width:1.2"/><rect x="2" y="5.5" width="12" height="4.5" rx="1.5" style="fill:none;stroke:var(--mu);stroke-width:1.1"/>',
  ss: `<rect width="7" height="10" style="fill:${SESSC.asia};opacity:.45"/><rect x="7.5" width="6" height="10" style="fill:${SESSC.eu};opacity:.45"/><rect x="14" width="8" height="10" style="fill:${SESSC.us};opacity:.45"/>`,
  rg: '<path d="M3 1v8" style="stroke:var(--mu);stroke-width:2"/><rect x="7" y="1" width="14" height="8" rx="1.5" style="fill:var(--ac);opacity:.3"/>',
};
/* 点击“近期信号”时自动打开的相关指标 */
const SIGIND = {
  金叉: 'EMA',
  死叉: 'EMA',
  MACD转正: 'MACD',
  MACD转负: 'MACD',
  RSI回升: 'RSI',
  RSI回落: 'RSI',
  破上轨: 'BOLL',
  破下轨: 'BOLL',
};
const TXT = {
  color: '',
  size: 13,
  backgroundColor: 'transparent',
  borderSize: 0,
  paddingLeft: 0,
  paddingRight: 0,
  paddingTop: 0,
  paddingBottom: 0,
};
/* ===== 标注的视觉规则：每类用不同的“线型 + 形状 + 标签样式”区分，虚线只留给止损/止盈 =====
   支撑阻力  贯穿实线（挡回≥3次为半透明区间），纯文字标签
   前高前低  从形成处起向右的点线射线，起点画 ◆
   信号      小三角，文字用弱化色
   情景      从触发K线起的盈亏框：目标一侧涨色框、止损一侧跌色框，入场实线 + 空心标签
   我的交易  买=蓝色▲、卖=橙色▼（与涨跌色区分），开平仓之间按盈亏着色的实线，平仓空心圆 + 实心盈亏标签
   我的持仓  粗实线 + 实心标签；我的止损/止盈为虚线 + 空心标签
   经济事件  公布时间所在K线上的竖点线（弱化色）+ 底部空心小标签（非农、CPI、FOMC…）
   我画的线  贯穿的强调色细实线 + 实心强调色标签“我的线”（别的实心标签都是涨跌色或交易的蓝橙）
   交易时段  很淡的整列底色（亚洲 / 欧洲 / 美国各一种颜色），每段左上角一个小字；只在 15 分钟、1 小时周期画，默认关
   右侧所有价位标签统一由标签层绘制，自动上下错开，不再互相压住 */
const TRC = [
    ['#2f6fd6', '#d9822b'],
    ['#5b9cf5', '#f0a73a'],
  ],
  DASH = { dot: [1.5, 3], dash: [5, 4], dashdot: [8, 3, 2, 3] };
function regOverlays() {
  const ov = (name, totalStep, fn) =>
    klinecharts.registerOverlay({
      name,
      totalStep,
      needDefaultPointFigure: false,
      needDefaultXAxisFigure: false,
      needDefaultYAxisFigure: false,
      createPointFigures: fn,
    });
  /* 横线：默认贯穿主图；ray=从该点所在K线起向右；diamond=起点画 ◆；nol=只画 ◆ 不画线；text=左侧文字（用于高亮） */
  ov('fbLine', 2, ({ overlay, coordinates, bounding }) => {
    const e = overlay.extendData,
      { x, y } = coordinates[0],
      x0 = e.ray ? x : 0,
      fg = [];
    if (!e.nol)
      fg.push({
        type: 'line',
        attrs: {
          coordinates: [
            { x: x0, y },
            { x: bounding.width, y },
          ],
        },
        styles: {
          style: e.dash ? 'dashed' : 'solid',
          dashedValue: DASH[e.dash] || [4, 3],
          size: e.size || 1,
          color: e.color,
        },
        ignoreEvent: true,
      });
    if (e.diamond)
      fg.push({
        type: 'polygon',
        attrs: {
          coordinates: [
            { x, y: y - 5 },
            { x: x + 4, y },
            { x, y: y + 5 },
            { x: x - 4, y },
          ],
        },
        styles: { style: 'fill', color: e.color },
        ignoreEvent: true,
      });
    if (e.text)
      fg.push({
        type: 'text',
        attrs: { x: x0 + 8, y: y - 3, text: e.text, align: 'left', baseline: 'bottom' },
        styles: { ...TXT, color: e.color },
        ignoreEvent: true,
      });
    /* tag：线起点处的小实心标记（如 SL / TP）。起点离右边太近时（刚开的仓），标记会落在右侧价位标签底下、互相压住，
       这时不画：那条线自己的标签（宽 e.lw）已经写着“止损 / 止盈” */
    if (e.tag && x0 + 36 < bounding.width - RIN - (WIDE() ? 0 : 70) - (e.lw || 0))
      fg.push({
        type: 'text',
        attrs: { x: x0 + 8, y, text: e.tag, align: 'left', baseline: 'middle' },
        styles: {
          ...TXT,
          size: 11,
          weight: 'bold',
          color: '#fff',
          backgroundColor: e.color,
          borderRadius: 2,
          paddingLeft: 3,
          paddingRight: 3,
          paddingTop: 1,
          paddingBottom: 1,
        },
        ignoreEvent: true,
      });
    return fg;
  });
  /* 线段：两点之间（用于把我的止损/止盈与持仓开仓点连起来） */
  ov('fbSeg', 3, ({ overlay, coordinates }) => [
    {
      type: 'line',
      attrs: { coordinates },
      styles: { style: 'solid', size: overlay.extendData.size || 1.5, color: overlay.extendData.color },
      ignoreEvent: true,
    },
  ]);
  /* 箭头：看多在最低价下方向上，看空在最高价上方向下 */
  /* 字：箭头挨得太近时字会叠在一起读不出来，所以从最新的往回排，和已经留下字的箭头压到一起的就只画三角、不写字
     （row 是不比它旧的箭头，新的在前，最后一个是它自己；按字的实际位置算：多头的字在最低价下面，空头的在最高价上面）。
     放大以后隔得开了字会回来；写了什么在“近期信号”列表和悬停卡里都有 */
  ov('fbArrow', 2, ({ overlay, coordinates, xAxis, yAxis }) => {
    const e = overlay.extendData,
      { x, y } = coordinates[0],
      s = e.dir > 0 ? 1 : -1,
      t = y + 5 * s,
      b = y + 13 * s,
      kept = [];
    for (const q of e.row || []) {
      const qy = yAxis.convertToPixel(q.px) + (q.dir > 0 ? 22 : -22),
        r = { q, x: xAxis.convertToPixel(q.i), y: qy, w: q.tw };
      if (kept.every(k => Math.abs(k.x - r.x) >= (k.w + r.w) / 2 + 6 || Math.abs(k.y - r.y) >= 18)) kept.push(r);
    }
    const fg = [
      {
        type: 'polygon',
        attrs: {
          coordinates: [
            { x, y: t },
            { x: x - 4, y: b },
            { x: x + 4, y: b },
          ],
        },
        styles: { style: 'fill', color: e.color },
      },
    ];
    /* nt：不写字（“信号的字”关着，默认如此）。是什么信号在悬停卡和“近期信号”列表里，点三角也会写出来 */
    if (!e.nt && (!e.row || kept.some(k => k.q === e.row[e.row.length - 1])))
      fg.push({
        type: 'text',
        attrs: { x, y: b + 2 * s, text: e.text, align: 'center', baseline: s > 0 ? 'top' : 'bottom' },
        styles: { ...TXT, size: 12, color: e.tc || e.color },
        ignoreEvent: true,
      });
    return fg;
  });
  /* 区间：两个价格之间的半透明带 */
  ov('fbZone', 3, ({ overlay, coordinates, bounding }) => {
    const e = overlay.extendData,
      y1 = Math.min(coordinates[0].y, coordinates[1].y),
      y2 = Math.max(coordinates[0].y, coordinates[1].y),
      w = bounding.width;
    return [
      {
        type: 'rect',
        attrs: { x: 0, y: y1, width: w, height: Math.max(2, y2 - y1) },
        styles: { style: 'fill', color: e.color + '22' },
        ignoreEvent: true,
      },
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: 0, y: y1 },
            { x: w, y: y1 },
          ],
        },
        styles: { style: 'solid', size: 1, color: e.color + '66' },
        ignoreEvent: true,
      },
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: 0, y: y2 },
            { x: w, y: y2 },
          ],
        },
        styles: { style: 'solid', size: 1, color: e.color + '66' },
        ignoreEvent: true,
      },
    ];
  });
  /* 竖条：高亮某一根K线；line 为真时中间再加一条细虚线（点击选中用，比悬停的淡竖条更明确） */
  ov('fbVBand', 2, ({ overlay, coordinates, bounding, barSpace }) => {
    const e = overlay.extendData,
      al = e.a != null ? Math.round(Math.min(255, e.a)).toString(16).padStart(2, '0') : e.alpha || '38',
      w = Math.max(6, ((barSpace && barSpace.bar) || 6) + 4),
      x = coordinates[0].x,
      r = [
        {
          type: 'rect',
          attrs: { x: x - w / 2, y: 0, width: w, height: bounding.height },
          styles: { style: 'fill', color: e.color + al },
          ignoreEvent: true,
        },
      ];
    if (e.line)
      r.push({
        type: 'line',
        attrs: {
          coordinates: [
            { x, y: 0 },
            { x, y: bounding.height },
          ],
        },
        styles: { style: 'dashed', dashedValue: [3, 3], size: 1, color: e.color + 'aa' },
        ignoreEvent: true,
      });
    return r;
  });
  /* 经济事件：竖线贯穿主图，底部小标签（row=1 的抬高一行，与相邻的错开），可点击高亮。
     top（非农、CPI、FOMC）：粗线 + K线宽的淡色竖带 + 实心标签，K线很密时也留标签；其他：细点线 + 空心标签，K线很密时只画线。
     fut（未公布）：虚线；pin（最近的未来事件）画到画面右边缘外时，只把标签钉在右边缘 */
  ov('fbEvent', 2, ({ overlay, coordinates, bounding, barSpace }) => {
    const e = overlay.extendData,
      x = coordinates[0].x,
      /* 窄屏的价格轴压在画布右边 70px 上（宽屏的已经算在 RIN 里），钉在右边的标签要让开它 */
      edge = bounding.width - RIN - 8 - (WIDE() ? 0 : 70),
      off = e.pin && x > edge,
      fg = [],
      label = (lx, align, text) =>
        fg.push({
          type: 'text',
          attrs: { x: lx, y: bounding.height - 6 - e.row * 22, text, align, baseline: 'bottom' },
          styles: {
            ...TXT,
            size: e.top ? 13 : 11,
            weight: e.top ? 700 : 400,
            color: e.top ? '#1a1205' : e.color,
            backgroundColor: e.top ? e.color : e.bg + 'dd',
            borderColor: e.top ? e.color : e.color + '99',
            borderSize: 1,
            borderRadius: 3,
            paddingLeft: 5,
            paddingRight: 5,
            paddingTop: e.top ? 2 : 1,
            paddingBottom: e.top ? 2 : 1,
          },
        });
    if (off) {
      label(edge, 'right', e.text + ' →');
      return fg;
    }
    /* 落在右侧面板下面的（更远的未来事件）不画：实心的琥珀色标签会透过半透明的面板，在面板的字后面晕出一团橙色 */
    if (x > edge) return fg;
    /* 已经公布的：只留一条淡淡的细线，不写标签、不铺竖带（是什么事件，鼠标移到那根K线上悬停卡里有，点这条线也会选中它）。
       日线上一屏有好几次 FOMC，每次一个实心标签太抢眼；还没公布的才是“接下来有什么”，照旧画全 */
    if (!e.fut) {
      fg.push({
        type: 'line',
        attrs: {
          coordinates: [
            { x, y: 0 },
            { x, y: bounding.height },
          ],
        },
        styles: { style: 'dashed', dashedValue: [1.5, 4], size: 1, color: e.color + (e.top ? '77' : '55') },
      });
      return fg;
    }
    if (e.top && barSpace)
      fg.push({
        type: 'rect',
        attrs: { x: x - barSpace.bar / 2, y: 0, width: barSpace.bar, height: bounding.height },
        styles: { style: 'fill', color: e.color + '1c' },
        ignoreEvent: true,
      });
    fg.push({
      type: 'line',
      attrs: {
        coordinates: [
          { x, y: 0 },
          { x, y: bounding.height },
        ],
      },
      styles: e.top
        ? { style: e.fut ? 'dashed' : 'solid', dashedValue: [5, 4], size: 1.5, color: e.color + 'cc' }
        : { style: 'dashed', dashedValue: e.fut ? [4, 4] : [1.5, 3], size: 1, color: e.color + '99' },
      ignoreEvent: true,
    });
    if (!barSpace || barSpace.gapBar >= (e.top ? 1 : 3)) label(x, 'center', e.text);
    return fg;
  });
  /* 交易时段底色：整个图只有这一个图形，extendData.segs 是按“同一天同一时段”分好的K线下标范围（core/context.js 的 sessBands），
     每次重画只算画面里看得到的那几段。每段从第一根的左边缘铺到最后一根的右边缘；够宽（≥30px）时在左上角写“亚洲 / 欧洲 / 美国”，
     位置让开顶栏和主图图例（每开一个主图指标图例多一行） */
  ov('fbSess', 2, ({ overlay, bounding, barSpace, xAxis }) => {
    const e = overlay.extendData,
      vr = chart.getVisibleRange(),
      hb = barSpace.halfBar,
      top = safeT() + 8 + 20 * MAIN.filter(n => on[n]).length,
      fg = [];
    for (const g of e.segs) {
      if (g.b < vr.from - 1 || g.a > vr.to) continue;
      const x1 = xAxis.convertToPixel(g.a) - hb,
        x2 = xAxis.convertToPixel(g.b) + hb,
        c = SESSC[g.k];
      fg.push({
        type: 'rect',
        attrs: { x: x1, y: 0, width: x2 - x1, height: bounding.height },
        styles: { style: 'fill', color: c + e.a },
        ignoreEvent: true,
      });
      if (x2 - x1 >= 30)
        fg.push({
          type: 'text',
          attrs: { x: x1 + 4, y: top, text: g.n, align: 'left', baseline: 'top' },
          styles: { ...TXT, size: 11, color: c + 'dd' },
          ignoreEvent: true,
        });
    }
    return fg;
  });
  /* 最新K线分界：最新一根K线右边缘画一条竖虚线，右侧（还没走出来的区域）铺一层淡淡的强调色，主图和各副图都画 */
  ov('fbNow', 2, ({ overlay, coordinates, bounding, barSpace }) => {
    const e = overlay.extendData,
      x = coordinates[0].x + ((barSpace && barSpace.halfGapBar) || 3);
    if (x >= bounding.width) return [];
    return [
      {
        type: 'rect',
        attrs: { x, y: 0, width: bounding.width - x, height: bounding.height },
        styles: { style: 'fill', color: e.color + '1a' },
        ignoreEvent: true,
      },
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x, y: 0 },
            { x, y: bounding.height },
          ],
        },
        styles: { style: 'dashed', dashedValue: [4, 4], size: 1, color: e.color + 'b0' },
        ignoreEvent: true,
      },
    ];
  });
  /* 接下来大概走多远（core/range.js）：从算起的那根收盘往右 h 根的一个框，外框是八成的范围，里面深一点的是一半的范围 */
  ov('fbRange', 2, ({ overlay, bounding, barSpace, xAxis, yAxis }) => {
    const e = overlay.extendData,
      hb = barSpace.halfGapBar || 3,
      x = xAxis.convertToPixel(e.i) + hb,
      x2 = xAxis.convertToPixel(e.i + e.h) + hb;
    if (x >= bounding.width || x2 <= 0) return [];
    const box = (r, a, line) => {
      const y1 = yAxis.convertToPixel(e.px + r),
        y2 = yAxis.convertToPixel(e.px - r);
      return {
        type: 'rect',
        attrs: { x, y: y1, width: x2 - x, height: y2 - y1 },
        styles: { style: line ? 'stroke_fill' : 'fill', color: e.color + a, borderColor: e.color + 'a0', borderSize: 1 },
        ignoreEvent: true,
      };
    };
    return [box(e.r80, '1c', 1), box(e.r50, '26', 0)];
  });
  /* 圆点：高亮信号时标出指标上的触发点（如 MACD 柱转正处、RSI 回升处、EMA 金叉处），外圈半透明 */
  ov('fbDot', 2, ({ overlay, coordinates }) => {
    const e = overlay.extendData,
      { x, y } = coordinates[0];
    return [
      {
        type: 'circle',
        attrs: { x, y, r: e.r + 4 },
        styles: { style: 'fill', color: e.color + '30' },
        ignoreEvent: true,
      },
      {
        type: 'circle',
        attrs: { x, y, r: e.r },
        styles: { style: 'stroke_fill', color: e.color + '55', borderColor: e.color, borderSize: 2 },
        ignoreEvent: true,
      },
    ];
  });
  /* 情景盈亏框：点依次为 入场/目标/止损（时间都取触发K线），从触发K线画到右边缘 */
  /* 圈出一根K线（入场条件里的触发K线）：圆角框套住最高到最低，上面写形态名 */
  ov('fbRing', 3, ({ overlay, coordinates }) => {
    const e = overlay.extendData,
      [hi, lo] = coordinates,
      w = Math.max(14, Math.min(26, (chart.getBarSpace ? chart.getBarSpace() : 8) + 10));
    return [
      {
        type: 'rect',
        attrs: { x: hi.x - w / 2, y: hi.y - 7, width: w, height: lo.y - hi.y + 14 },
        styles: { style: 'stroke', borderColor: e.color, borderSize: 2, borderRadius: w / 2 },
        ignoreEvent: true,
      },
      {
        type: 'text',
        /* 字往左写：右边是价位标签 */
        attrs: { x: hi.x + w / 2, y: hi.y - 12, text: e.text, align: 'right', baseline: 'bottom' },
        styles: {
          ...TXT,
          color: e.bg || '#fff',
          backgroundColor: e.color,
          borderRadius: 4,
          paddingLeft: 6,
          paddingRight: 6,
          paddingTop: 3,
          paddingBottom: 3,
        },
        ignoreEvent: true,
      },
    ];
  });
  ov('fbBox', 4, ({ overlay, coordinates, bounding }) => {
    const e = overlay.extendData,
      [en, tg, sl] = coordinates,
      x0 = en.x,
      w = Math.max(0, bounding.width - x0),
      up = tg.y < en.y,
      box = (a, c) => ({
        type: 'rect',
        attrs: { x: x0, y: Math.min(a.y, en.y), width: w, height: Math.max(1, Math.abs(a.y - en.y)) },
        styles: { style: 'fill', color: c },
        ignoreEvent: true,
      });
    return [
      box(tg, e.win + '26'),
      box(sl, e.loss + '26'),
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x: x0, y: en.y },
            { x: bounding.width, y: en.y },
          ],
        },
        styles: { style: 'solid', size: 1.5, color: e.color },
        ignoreEvent: true,
      },
      /* 右边放不下（会被价位标签压住）时不写：做多还是做空、盈亏比在条件单和“情景”里都有 */
      ...(x0 + 4 + txtW(e.text, 13) + 10 < bounding.width - RIN - (WIDE() ? 0 : 70) - e.lw
        ? [
            {
              type: 'text',
              attrs: {
                x: x0 + 4,
                y: en.y + (up ? 4 : -4),
                text: e.text,
                align: 'left',
                baseline: up ? 'top' : 'bottom',
              },
              styles: {
                ...TXT,
                color: e.color,
                backgroundColor: e.bg,
                borderColor: e.color,
                borderSize: 1,
                borderRadius: 3,
                paddingLeft: 4,
                paddingRight: 4,
                paddingTop: 2,
                paddingBottom: 2,
              },
              ignoreEvent: true,
            },
          ]
        : []),
    ];
  });
  /* 我的已平仓交易：开仓三角（买▲在价下、卖▼在价上）→ 按盈亏着色的实线 → 平仓空心圆 + 实心盈亏标签 */
  const tri = (x, y, buy) =>
    buy
      ? [
          { x, y: y + 2 },
          { x: x - 6, y: y + 12 },
          { x: x + 6, y: y + 12 },
        ]
      : [
          { x, y: y - 2 },
          { x: x - 6, y: y - 12 },
          { x: x + 6, y: y - 12 },
        ];
  /* 盈亏标签：日线这类大周期上，几笔交易挤在相邻的几根K线里，标签会叠成一团。和箭头的字一样从最新的一笔往回排，
     标签和已经留下的压到一起的就不写（连线、三角、圆照画）。all 是这一批交易的平仓位置和标签宽度（新的在前），
     同一帧里各笔交易算出来的结果一样，所以按画面位置记一次（trKeep） */
  ov('fbTrade', 3, ({ overlay, coordinates, barSpace, xAxis, yAxis }) => {
    const e = overlay.extendData,
      [a, b] = coordinates,
      hb = ((barSpace && barSpace.bar) || 6) / 2;
    let show = true;
    if (e.all) {
      const key = [
        e.all.length,
        e.all[0].id,
        xAxis.convertToPixel(0),
        barSpace.bar,
        yAxis.convertToPixel(e.all[0].v),
      ].join('|');
      if (trKeep.key !== key) {
        const kept = [];
        for (const q of e.all) {
          const r = { id: q.id, x: xAxis.convertToPixel(q.i) + 8, y: yAxis.convertToPixel(q.v), w: q.tw };
          if (kept.every(k => r.x + r.w < k.x || k.x + k.w < r.x || Math.abs(k.y - r.y) >= 17)) kept.push(r);
        }
        trKeep = { key, ids: new Set(kept.map(k => k.id)) };
      }
      show = trKeep.ids.has(e.id);
    }
    /* 开仓和平仓落在同一根或紧挨着的K线上（大周期上看日内的交易）：画不出连线，三角和圆还会叠在一起，
       只画一个按盈亏着色的实心圆点；放大到两头分得开了再画完整的 */
    if (Math.abs(b.x - a.x) < 12) {
      const dot = [
        {
          type: 'circle',
          attrs: { x: b.x, y: b.y, r: 4 },
          styles: { style: 'stroke_fill', color: e.pl, borderColor: e.bg || e.pl, borderSize: 1 },
        },
      ];
      if (show)
        dot.push({
          type: 'text',
          attrs: { x: b.x + 8, y: b.y, text: e.text, align: 'left', baseline: 'middle' },
          styles: {
            ...TXT,
            size: 11,
            color: '#fff',
            backgroundColor: e.pl,
            borderRadius: 3,
            paddingLeft: 3,
            paddingRight: 3,
            paddingTop: 1,
            paddingBottom: 1,
          },
        });
      return dot;
    }
    const fg = [
      /* 开平仓之间的时间 × 价格范围铺一层很淡的盈亏色 */
      {
        type: 'rect',
        attrs: {
          x: Math.min(a.x, b.x) - hb,
          y: Math.min(a.y, b.y),
          width: Math.abs(b.x - a.x) + hb * 2,
          height: Math.max(2, Math.abs(b.y - a.y)),
        },
        styles: { style: 'fill', color: e.pl + '1c' },
        ignoreEvent: true,
      },
      /* 连线、三角、圆、标签可点击（底色框不响应，避免挡住图表拖动） */
      { type: 'line', attrs: { coordinates: [a, b] }, styles: { style: 'solid', size: 1.5, color: e.pl } },
      { type: 'polygon', attrs: { coordinates: tri(a.x, a.y, e.buy) }, styles: { style: 'fill', color: e.color } },
      {
        type: 'circle',
        attrs: { x: b.x, y: b.y, r: 4 },
        styles: { style: 'stroke', color: e.pl, borderColor: e.pl, borderSize: 2 },
      },
    ];
    if (show)
      fg.push({
        type: 'text',
        attrs: { x: b.x + 8, y: b.y, text: e.text, align: 'left', baseline: 'middle' },
        styles: {
          ...TXT,
          size: 11,
          color: '#fff',
          backgroundColor: e.pl,
          borderRadius: 3,
          paddingLeft: 3,
          paddingRight: 3,
          paddingTop: 1,
          paddingBottom: 1,
        },
      });
    return fg;
  });
  /* 我的持仓：点依次为 开仓 / 当前价；开仓价到当前价之间从开仓K线起铺一层盈亏色（浮盈涨色、浮亏跌色），开仓三角 + 粗实线延伸到右边缘（标签在标签层） */
  ov('fbPos', 3, ({ overlay, coordinates, bounding }) => {
    const e = overlay.extendData,
      { x, y } = coordinates[0],
      cy = coordinates[1] ? coordinates[1].y : y;
    return [
      {
        type: 'rect',
        attrs: { x, y: Math.min(y, cy), width: Math.max(0, bounding.width - x), height: Math.max(1, Math.abs(cy - y)) },
        styles: { style: 'fill', color: e.pl + '22' },
        ignoreEvent: true,
      },
      {
        type: 'line',
        attrs: {
          coordinates: [
            { x, y },
            { x: bounding.width, y },
          ],
        },
        styles: { style: 'solid', size: 2, color: e.color },
      },
      { type: 'polygon', attrs: { coordinates: tri(x, y, e.buy) }, styles: { style: 'fill', color: e.color } },
    ];
  });
  /* 右侧标签层：所有价位标签在此统一绘制。排布在 lablay.js 的 layLabels：挤在一起时居中散开，
     还挤就先收起支撑阻力的字，再收入场参考；标签之间留 2px 缝，最下面 30px 留给经济事件的标签）。
     右侧面板展开时价格轴左移 RIN，标签跟着贴在价格轴左边（线条仍延伸到面板下面）。
   样式：plain=纯文字（垫一块接近不透明的面板色，和实心、空心标签一样高），outline=空心框，fill=实心框 */
  ov('fbLabels', 2, ({ overlay, coordinates, bounding }) => {
    const e = overlay.extendData,
      h = bounding.height,
      w = bounding.width - RIN,
      /* 相邻标签的中心至少隔这么远：标签高度（13px 字约 19，11px 字约 16）再留 2px 缝，挤在一起时也分得清是几条 */
      G = e.small ? 18 : 21,
      L = layLabels(
        e.labs.map((l, i) => ({ ...l, y: coordinates[i].y })).filter(l => l.y >= -2 && l.y <= h + 2),
        { G, lo: 8, hi: h - 30 }
      );
    const pad = { paddingLeft: 4, paddingRight: 4, paddingTop: 1, paddingBottom: 1, borderRadius: 3 };
    return L.flatMap(l => {
      const st =
          l.kind == 'fill'
            ? { ...pad, color: '#fff', backgroundColor: l.color }
            : l.kind == 'outline'
              ? { ...pad, color: l.color, backgroundColor: e.bg, borderColor: l.color, borderSize: 1 }
              : { ...pad, color: l.color, backgroundColor: e.bg + 'e6' },
        fg = [];
      if (Math.abs(l.ay - l.y) > 2)
        fg.push({
          type: 'line',
          attrs: {
            coordinates: [
              { x: w - 3, y: l.y },
              { x: w - 3, y: l.ay },
            ],
          },
          styles: { style: 'solid', size: 1, color: l.color },
          ignoreEvent: true,
        });
      fg.push({
        type: 'text',
        attrs: { x: w - 8, y: l.ay, text: l.text, align: 'right', baseline: 'middle' },
        styles: { ...TXT, size: e.small ? 11 : 13, ...st },
        ignoreEvent: true,
      });
      return fg;
    });
  });
}
/* 取主题颜色。三位写法的十六进制（浅色主题的 #fff）补成六位：很多地方在颜色后面直接拼两位透明度（如 bg + 'cc'），
   三位的拼出来不是有效颜色，画布会沿用上一次的填充色，标签就成了一块实心色块 */
const cssv = n => {
  const v = getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  return /^#[0-9a-f]{3}$/i.test(v) ? '#' + [...v.slice(1)].map(c => c + c).join('') : v;
};
/* 画布上一段文字大约多宽（像素）：汉字按字号算，字母数字按 0.58 个字号。只用来判断箭头的字会不会互相压住 */
const txtW = (t, size) => [...t].reduce((w, c) => w + (c.charCodeAt(0) > 255 ? size : size * 0.58), 0);
/* 图上点击：交易/持仓/信号箭头可点击高亮；点在图上空白处取消高亮（拖动图表不算点击）。
   ovHit 记录刚点中图形的时间，让随后冒泡上来的 DOM click 不再当作“点空白” */
let ovHit = 0,
  downXY = null;
const ovClick = fn => () => {
  ovHit = Date.now();
  fn();
  return true;
};
/* 单笔交易/持仓的图上图形与右侧标签：drawMarks 画全部交易时用，“我的交易”隐藏时高亮某一笔也用它临时画出这一笔。
   持仓：止损/止盈离现价 30% 以内才画（过滤 eToro 默认的远端止损）；止损/止盈为从开仓K线起的点划线 + 起点 SL/TP 标记 + 从开仓价连过来的竖线，
   右侧实心标签写出触及时的大约盈亏（价格差 × 数量，未计费用） */
function trMarks(t, open) {
  const U = cssv('--up'),
    D = cssv('--dn'),
    [TB, TS] = TRC[DARK[theme] ? 1 : 0],
    f = v => v.toFixed(cur.p),
    ts = bars[bars.length - 1].timestamp,
    now = bars[bars.length - 1].close,
    items = [],
    labs = [],
    lab = (v, text, color) => labs.push({ v, text, color, kind: 'fill', pri: 3 });
  if (!open) {
    const a = snapTs(t.openTs),
      b = snapTs(t.closeTs);
    if (a && b)
      items.push({
        name: 'fbTrade',
        points: [
          { timestamp: a, value: t.openRate },
          { timestamp: b, value: t.closeRate },
        ],
        onClick: ovClick(() => hlTrade(t, 'c|' + t.id, 1)),
        extendData: {
          buy: t.isBuy,
          color: t.isBuy ? TB : TS,
          pl: t.netProfit >= 0 ? U : D,
          text: money(t.netProfit, t.closeTs),
        },
      });
    return { items, labs };
  }
  const a = snapTs(t.openTs) || bars[0].timestamp,
    up = (now - t.openRate) * (t.isBuy ? 1 : -1) >= 0,
    pAt = v => (v - t.openRate) * (t.isBuy ? 1 : -1) * t.units;
  items.push({
    name: 'fbPos',
    points: [
      { timestamp: a, value: t.openRate },
      { timestamp: ts, value: now },
    ],
    onClick: ovClick(() => hlTrade(t, 'o|' + t.id, 1)),
    extendData: { buy: t.isBuy, color: t.isBuy ? TB : TS, pl: up ? U : D },
  });
  lab(
    t.openRate,
    `${t.isBuy ? '多' : '空'} @${f(t.openRate)}${t.pnl != null && WIDE() ? ' ' + money(t.pnl) : ''}`,
    t.pnl == null ? (t.isBuy ? TB : TS) : t.pnl >= 0 ? U : D
  );
  [
    [t.sl, '止损', 'SL', D],
    [t.tp, '止盈', 'TP', U],
  ].forEach(([v, n, tag, c]) => {
    if (v > 0 && Math.abs(v - now) / now < 0.3) {
      items.push({
        name: 'fbSeg',
        points: [
          { timestamp: a, value: t.openRate },
          { timestamp: a, value: v },
        ],
        extendData: { color: c },
      });
      /* 窄屏右边的空白窄，止损止盈只写价位；碰到时大约盈亏多少在交易页那笔持仓里 */
      const text = WIDE() ? `${n} ${f(v)} ≈${money(pAt(v))}` : `${n} ${f(v)}`;
      items.push({
        name: 'fbLine',
        points: [{ timestamp: a, value: v }],
        extendData: { color: c, size: 1.5, dash: 'dashdot', ray: 1, tag, lw: txtW(text, WIDE() ? 13 : 11) + 20 },
      });
      lab(v, text, c);
    }
  });
  return { items, labs };
}
let ovSig = '',
  lastM = null,
  trKeep = { key: '', ids: new Set() };
/* 时间落在第几根K线上（没有正好对上的取它前面那根） */
function barIdx(ts) {
  let lo = 0,
    hi = bars.length - 1;
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (bars[m].timestamp <= ts) lo = m;
    else hi = m - 1;
  }
  return lo;
}
function drawMarks(m) {
  lastM = m;
  sessMark();
  rangeMark();
  const f = v => v.toFixed(cur.p),
    items = [],
    labs = [],
    U = cssv('--up'),
    D = cssv('--dn'),
    A = cssv('--ac'),
    BG = cssv('--pn'),
    MU = cssv('--mu'),
    [TB, TS] = TRC[DARK[theme] ? 1 : 0],
    ts = bars.length ? bars[bars.length - 1].timestamp : 0,
    lab = (v, text, color, kind = 'plain', pri = 0) => labs.push({ v, text, color, kind, pri });
  if (m) {
    const now = bars.length ? bars[bars.length - 1].close : m.t.a.c,
      x = m.t.a.a,
      M = mainLv(m.L, now, x, tf),
      pm = [];
    /* 价位标注：支撑阻力（挡回≥3次的画成区间）+ 当前及更大周期的前高/前低；同侧相距 0.3 ATR 内的合并成一条。
       标签写短（2026-11-27）：只写最大的那个周期，挡回次数写成“×N”，放得进最新K线右边的空白里、不盖住最新的K线；
       参与的全部周期在面板的“关键价位”里 */
    /* “最近的支撑阻力”只画现价上方、下方最近的各一条（分析页顶上“位置”那一块说的就是这两条）；
       mainLv 挑出来的其余几条归“其余的价位”，默认不画 */
    const nearL = [M.sup, M.res].map(a => [...a].sort((u, v) => Math.abs(u.p - now) - Math.abs(v.p - now))[0]);
    M.sup
      .concat(M.res, edgeLv(m, now))
      .filter(l => (nearL.includes(l) || l.from ? MK.sr : MK.far))
      .forEach(l =>
        pm.push({
          p: l.p,
          side: l.side,
          big: TFW[l.top] >= 5,
          low: TFW[l.top] < TFW[tf],
          zone: l.touch >= 3 ? [Math.min(l.zlo, l.p - x * 0.15), Math.max(l.zhi, l.p + x * 0.15)] : null,
          tf: l.top,
          t: `${l.top} ${l.side > 0 ? '支撑' : '阻力'}${l.touch >= 3 ? '×' + l.touch : ''}`,
        })
      );
    if (MK.hl)
      TFS.slice(TFS.indexOf(tf)).forEach(k => {
        const r = prevHL(C[k], now);
        if (r.hi) pm.push({ p: r.hi.p, ts: r.hi.ts, side: -1, big: TFW[k] >= 5, hl: k, t: '前高' });
        if (r.lo) pm.push({ p: r.lo.p, ts: r.lo.ts, side: 1, big: TFW[k] >= 5, hl: k, t: '前低' });
      });
    pm.sort((a, b) => a.p - b.p);
    const mg = [];
    for (const q of pm) {
      const g = mg[mg.length - 1];
      if (g && g.side == q.side && q.p - g.p <= x * 0.3) {
        g.m.push(q);
        g.big = g.big || q.big;
        g.zone = g.zone || q.zone;
      } else mg.push({ ...q, m: [q] });
    }
    /* 合并后的标签只写一条：有支撑阻力时写其中周期最大的那条（同一处还有前高/前低就加 ◆ 前缀），只有前高/前低时写周期最大的那个 */
    mg.forEach(g => {
      const hl = g.m.filter(q => q.hl),
        sr = g.m.filter(q => !q.hl),
        col = g.side > 0 ? U : D,
        best = sr.length ? sr.reduce((a, q) => (TFW[q.tf] > TFW[a.tf] ? q : a)) : null,
        top = hl.length ? hl.reduce((a, q) => (TFW[q.hl] > TFW[a.hl] ? q : a)) : null,
        text = best ? `${top ? '◆' : ''}${best.t} ${f(best.p)}` : `◆${top.hl}${top.t} ${f(top.p)}`,
        o = hl.length ? hl.reduce((a, q) => (q.ts < a.ts ? q : a)) : null,
        ot = o && (snapTs(o.ts) || bars[0].timestamp);
      if (g.zone)
        items.push({
          name: 'fbZone',
          points: [
            { timestamp: ts, value: g.zone[1] },
            { timestamp: ts, value: g.zone[0] },
          ],
          extendData: { color: col },
        });
      else if (sr.length)
        items.push({
          name: 'fbLine',
          points: [{ timestamp: ts, value: g.p }],
          extendData: { color: sr.every(q => q.low) ? col + '99' : col, size: g.big ? 1.5 : 1 },
        });
      /* 前高/前低：单独出现时画点线射线；与支撑阻力重合时只在形成处画 ◆ */
      if (o)
        items.push({
          name: 'fbLine',
          points: [{ timestamp: ot, value: o.p }],
          extendData: { color: col, size: g.big ? 1.5 : 1, dash: 'dot', ray: 1, diamond: 1, nol: sr.length > 0 },
        });
      lab(g.p, text, col);
    });
    /* 最近 80 根内的重要信号，同一根K线同方向的合并成一个箭头，最多 8 个 */
    if (MK.ar) {
      const n = m.t.n,
        grp = new Map();
      for (const g of m.t.a.sigs) {
        if (g.i < n - 80 || !bars[g.i]) continue;
        const b = bars[g.i],
          px = g.dir > 0 ? b.low : b.high,
          near = m.L.find(l => isKey(l, tf) && Math.abs(l.p - px) <= x * 0.5),
          sn = SHORT[g.t] || g.t;
        if (!KEYSIG.has(sn) && !near) continue;
        const k = g.i + ':' + g.dir,
          o = grp.get(k) || { g, b, px, near, ns: [] };
        o.ns.push(sn);
        o.near = o.near || near;
        grp.set(k, o);
      }
      const arr = [...grp.values()].slice(-8);
      arr.forEach(o => {
        o.text = o.ns.join('+') + (o.near ? `·${o.g.dir > 0 ? '支撑' : '阻力'}` : '');
        o.tw = txtW(o.text, 12);
      });
      arr.forEach(({ g, b, px, text }) =>
        items.push({
          name: 'fbArrow',
          points: [{ timestamp: b.timestamp, value: px }],
          onClick: ovClick(() => hlSig(g, 1)),
          extendData: {
            dir: g.dir,
            color: g.dir > 0 ? U : D,
            tc: MU,
            text,
            nt: !MK.at,
            row: arr
              .filter(q => q.g.i > g.i || q.g === g)
              .sort((u, v) => v.g.i - u.g.i || (v.g === g ? -1 : 1))
              .map(q => ({ i: q.g.i, px: q.px, dir: q.g.dir, tw: q.tw })),
          },
        })
      );
    }
    /* 情景：只画仍有效（已触发、未止损未到目标）的——从触发K线起的盈亏框 + 右侧空心标签 */
    /* 入场条件（分析页最上面的条件单，core/summary.js 的 entryCheck）里那次触发：不管“情景”开没开都画它的盈亏框，
       再把触发的那根K线圈出来 */
    const eg = MK.en ? (entryCheck({ tf, m, px: now }) || {}).plan : null;
    if (MK.pl || eg)
      m.sc
        .flatMap(c => c.trigs)
        .forEach(g => {
          const mine = eg && eg.ts === g.ts && eg.entry === g.entry;
          if (g.state != '已触发' || !(MK.pl || mine)) return;
          if (mine) {
            const b = bars.find(k => k.timestamp === g.ts);
            if (b)
              items.push({
                name: 'fbRing',
                points: [
                  { timestamp: g.ts, value: b.high },
                  { timestamp: g.ts, value: b.low },
                ],
                extendData: { color: cssv('--tx'), bg: BG, text: g.shape },
              });
          }
          items.push({
            name: 'fbBox',
            points: [
              { timestamp: g.ts, value: g.entry },
              { timestamp: g.ts, value: g.tgt },
              { timestamp: g.ts, value: g.stop },
            ],
            extendData: {
              color: A,
              win: U,
              loss: D,
              bg: BG,
              text: `${g.kind}${g.dir > 0 ? '做多' : '做空'} · 1:${g.rr.toFixed(1)}`,
              lw: txtW(`参考入场 ${f(g.entry)}`, WIDE() ? 13 : 11) + 20,
            },
          });
          /* 写“参考”：和我自己持仓的止损止盈分得开 */
          lab(g.entry, `参考入场 ${f(g.entry)}`, A, 'outline', 1);
          lab(g.tgt, `参考目标 ${f(g.tgt)}`, U, 'outline', 2);
          lab(g.stop, `参考止损 ${f(g.stop)}`, D, 'outline', 2);
        });
    /* 我的交易：当前持仓和它们的止损/止盈（“我的持仓”）；最近 60 笔已平仓（开平仓都在已加载数据范围内的）归“已平仓的交易”，默认不画 */
    if ((MK.tr || MK.trc) && TR && TR.sym === cur.sym) {
      const cl = (MK.trc ? TR.closed.slice(-60) : []).map(t => trMarks(t).items[0]).filter(Boolean),
        all = cl
          .map((it, k) => ({
            id: k,
            i: barIdx(it.points[1].timestamp),
            v: it.points[1].value,
            tw: txtW(it.extendData.text, 11) + 8,
          }))
          .reverse();
      cl.forEach((it, k) => Object.assign(it.extendData, { id: k, all }));
      items.push(...cl);
      (MK.tr ? TR.open : []).forEach(p => {
        const r = trMarks(p, 1);
        items.push(...r.items);
        labs.push(...r.labs);
      });
    }
    /* 正在看一笔已平仓的单子（hlPast）：上面这些说的都是今天，变淡 */
    if (hlPast()) {
      const dim = c => (/^#[0-9a-f]{6}/i.test(c) ? c.slice(0, 7) + '55' : c);
      items
        .filter(i => ['fbLine', 'fbZone', 'fbPos', 'fbBox'].includes(i.name))
        .forEach(i => ['color', 'pl', 'win', 'loss'].forEach(k => i.extendData[k] && (i.extendData[k] = dim(i.extendData[k]))));
      labs.forEach(l => {
        l.kind = 'plain';
        l.color = l.color.slice(0, 7) + '88';
      });
    }
  }
  /* 我画的线（alerts.js）：贯穿的强调色细实线 + 右侧实心标签。预警关着也画，线是按品种存的，换周期也在 */
  if (bars.length && cur.src != 'csv')
    myLines().forEach(l => {
      items.push({ name: 'fbLine', points: [{ timestamp: ts, value: l.p }], extendData: { color: A, size: 1 } });
      lab(l.p, `我的线 ${f(l.p)}`, A, 'fill', 3);
    });
  items.push(...evMarks());
  if (labs.length)
    items.push({
      name: 'fbLabels',
      points: labs.map(l => ({ timestamp: ts, value: l.v })),
      extendData: { labs, bg: BG, small: !WIDE() },
    });
  const sig = JSON.stringify([
    cur.sym,
    tf,
    theme,
    scheme,
    WIDE(),
    MK.at,
    hlPast(),
    items.map(i => [i.name, i.points, i.extendData.text, i.extendData.labs && i.extendData.labs.map(l => l.text)]),
  ]);
  if (sig === ovSig) return;
  ovSig = sig;
  chart.removeOverlay({ groupId: 'fb' });
  items.forEach(i => chart.createOverlay({ ...i, groupId: 'fb', lock: true }));
}
/* 最新K线分界线：最新K线、打开的副图或主题变了才重画（实时推送时同一根K线更新不重画） */
let nowSig = '';
function nowMark() {
  if (!bars.length) return;
  const ps = ['candle_pane', ...INDS.filter(n => on[n] && !MAIN.includes(n)).map(n => 'p_' + n)],
    ts = bars[bars.length - 1].timestamp,
    color = cssv('--ac'),
    sig = ts + ps.join() + color;
  if (sig === nowSig) return;
  nowSig = sig;
  chart.removeOverlay({ groupId: 'now' });
  ps.forEach(pid =>
    chart.createOverlay(
      {
        name: 'fbNow',
        groupId: 'now',
        lock: true,
        zLevel: -1,
        points: [{ timestamp: ts, value: 0 }],
        extendData: { color },
      },
      pid
    )
  );
}
/* 交易时段底色（“标注”菜单的“交易时段”，默认关）：只在 15 分钟、1 小时周期画（见 core/context.js 的 SESS_TFS）。
   单独一组图形，放在最底层；K线多了一根、换了品种周期或主题才重建，平移缩放时由 fbSess 自己按画面重算 */
let ssSig = '';
function sessMark() {
  const show = MK.ss && bars.length && cur.src != 'csv' && SESS_TFS.includes(tf),
    last = bars[bars.length - 1],
    sig = show ? [cur.sym, cur.src, tf, bars.length, bars[0].timestamp, last.timestamp, theme].join('|') : '';
  if (sig === ssSig) return;
  ssSig = sig;
  chart.removeOverlay({ groupId: 'ss' });
  if (!show) return;
  chart.createOverlay({
    name: 'fbSess',
    groupId: 'ss',
    lock: true,
    zLevel: -2,
    points: [{ timestamp: last.timestamp, value: last.close }],
    extendData: {
      a: DARK[theme] ? '18' : '16',
      segs: sessBands(bars).map(g => ({ ...g, n: SESS.find(s => s.k == g.k).s })),
    },
  });
}
/* 接下来大概走多远：只在 1 小时周期画之后 5 根那一档（只看一根的，框和正在走的K线重在一起）。分析页的那一块用同一份数（panel.js 的 rgAll） */
let rgSig = '';
function rangeMark() {
  const r = MK.rg && bars.length && cur.src != 'csv' ? rgAll().find(q => q.tf == tf && q.h > 1) : null,
    sig = r ? [cur.sym, cur.src, tf, bars.length, r.i, r.px, r.r80, theme].join('|') : '';
  if (sig === rgSig) return;
  rgSig = sig;
  chart.removeOverlay({ groupId: 'rg' });
  if (!r) return;
  chart.createOverlay({
    name: 'fbRange',
    groupId: 'rg',
    lock: true,
    zLevel: -1,
    points: [{ timestamp: bars[r.i].timestamp, value: r.px }],
    extendData: { i: r.i, h: r.h, px: r.px, r50: r.r50, r80: r.r80, color: cssv('--ac') },
  });
}
