/* 全局状态、主题、数据加载与页面初始化（最后加载） */
/* ===== 界面 ===== */
/* 地址后面可以带品种和周期：http://127.0.0.1:8787/#GOLD/1h（Cirra 气泡上“打开 MarketLens”的链接用，SPEC 3.3.21）。
   品种认自选列表里的代码，也认它在各数据服务里的代码（GC=F 就是黄金）；不认识的、没写的照旧。只在打开页面时看一次 */
const HASH = (() => {
  try {
    const [s, f] = decodeURIComponent(location.hash.slice(1)).split('/');
    const it = s ? WL.find(w => w.sym == s || Object.values(w.srcs || {}).includes(s)) : null;
    /* 真实品种要经本地代理；公开演示页上只认模拟品种 */
    return { it: it && (LOCAL || it.src == 'demo') ? it : null, tf: TFS.includes(f) ? f : null };
  } catch (_) {
    return {};
  }
})();
/* 默认品种：地址里写的；否则上次选的；否则经本地代理打开时用 eToro GOLD，其他情况（GitHub Pages、直接打开文件）用模拟 GC */
let chart,
  cur = HASH.it || WL.find(w => w.sym == LS.get('sym')) || (LOCAL ? WL[0] : WL.find(w => w.src == 'demo')),
  tf = HASH.tf || '1d',
  bars = [],
  ALL = {},
  C = {},
  unsub,
  live = 0,
  scheme = LS.get('scheme', 'intl'),
  /* 第一次打开（本地没有保存过）时：深色主题；图上只画回答“价格在哪”的几样——现价上下最近的支撑和阻力各一条、自己的持仓和止损止盈、
     信号的小三角（不写字）、还没公布的重要事件。其余的价位、前高前低、已平仓的交易、信号的字、情景默认不画，在“标注”菜单里打开
     （各项的意思见 marks.js 的 MKN；存过旧选择的浏览器怎么处理见 config.js 的 UIV） */
  theme = LS.get('theme', 'dark'),
  MK = { sr: 1, far: 0, hl: 0, tr: 1, trc: 0, ar: 1, at: 0, pl: 0, en: 1, ev: 1, ...LS.get('marks', {}) },
  /* PCOL：右侧面板收起成图标条；WCOL：左侧自选收起成竖窄条（都记在本地）；FOCUS：专注模式（只看K线，不记） */
  PCOL = LS.get('pnCol', 0),
  /* 自选第一次打开时先收着（宽屏、窄屏都是），不盖K线；点顶栏的品种名展开。收着时不再留左边那条竖窄条 */
  WCOL = LS.get('wlCol', 1),
  FOCUS = 0,
  /* 各数据服务是否可用（本地代理 /api/sources），设置里的数据源按钮据此置灰 */
  SRCOK = null,
  on = {},
  volPref = 1,
  seen = new Set();
const MAIN = ['MA', 'EMA', 'BOLL'],
  INDS = ['MA', 'EMA', 'BOLL', 'VOL', 'MACD', 'RSI', 'KDJ'];
const PAL = {
    eye: ['#3f9b6e', '#cf5f57'],
    eyeDark: ['#5aa67e', '#c8716a'],
    cyber: ['#00f5a0', '#ff2e88'],
    light: ['#0ecb81', '#f6465d'],
    dark: ['#0ecb81', '#f6465d'],
  },
  TH = { eye: '护眼模式', eyeDark: '深色护眼', light: '浅色模式', dark: '深色模式', cyber: '赛博朋克' },
  /* 设置菜单里主题小圆片的两种颜色：底色 / 强调色 */
  THC = {
    eye: ['#e6ebdc', '#4a7891'],
    eyeDark: ['#1b201c', '#6f9ab0'],
    cyber: ['#07060f', '#00f0ff'],
    light: ['#f4f5f8', '#2563eb'],
    dark: ['#0b0e14', '#4c8dff'],
  };
const DARK = { eyeDark: 1, dark: 1, cyber: 1 },
  GRID = { eye: '#d6dccb', eyeDark: '#2c342d', cyber: '#16123a' };
const fmt = (k, ts) =>
  new Date(ts).toLocaleString(
    'zh-CN',
    k == '1M'
      ? { year: 'numeric', month: 'numeric' }
      : /[dwM]$/.test(k)
        ? { year: '2-digit', month: 'numeric', day: 'numeric' }
        : { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false }
  );
function style() {
  if (!PAL[theme]) theme = 'dark';
  const [g, r] = PAL[theme],
    U = scheme == 'cn' ? r : g,
    D = scheme == 'cn' ? g : r,
    de = document.documentElement,
    rt = de.style;
  de.dataset.theme = theme;
  rt.setProperty('--up', U);
  rt.setProperty('--dn', D);
  rt.setProperty('--tb', TRC[DARK[theme] ? 1 : 0][0]);
  rt.setProperty('--ts', TRC[DARK[theme] ? 1 : 0][1]);
  chart.setStyles(DARK[theme] ? 'dark' : 'light');
  if (GRID[theme]) chart.setStyles({ grid: { horizontal: { color: GRID[theme] }, vertical: { color: GRID[theme] } } });
  /* 赛博朋克：十字光标用青色虚线 */
  if (theme == 'cyber')
    chart.setStyles({
      crosshair: {
        horizontal: { line: { color: '#00f0ff88' }, text: { backgroundColor: '#00b8c4', borderColor: '#00f0ff' } },
        vertical: { line: { color: '#00f0ff88' }, text: { backgroundColor: '#00b8c4', borderColor: '#00f0ff' } },
      },
    });
  /* 左上角自带的K线数值提示与悬停信息卡重复，关掉；指标图例改为页面自绘（见 legend），图表库自带的也关掉。
     价格轴固定 70px 宽：默认按刻度文字自动定宽，滚动时 MACD 等副图的刻度（如 -80.0000 / 40.0000）宽度一变，
     各窗口的画布就要改尺寸，而改了尺寸的画布要等浏览器下一次尺寸回调才重画——表现为K线先动、指标晚一帧才跟上 */
  chart.setStyles({
    yAxis: { size: 70 },
    candle: {
      tooltip: { showRule: 'none' },
      bar: { upColor: U, downColor: D, upBorderColor: U, downBorderColor: D, upWickColor: U, downWickColor: D },
    },
    indicator: {
      tooltip: { showRule: 'none' },
      bars: [
        {
          style: 'fill',
          borderStyle: 'solid',
          borderSize: 1,
          borderDashedValue: [2, 2],
          upColor: U + '99',
          downColor: D + '99',
          noChangeColor: '#888888',
        },
      ],
    },
  });
  document.querySelectorAll('#thm [data-th]').forEach(b => b.classList.toggle('on', b.dataset.th == theme));
  $('#thmn').textContent = TH[theme];
  document.querySelectorAll('#sch [data-sc]').forEach(b => b.classList.toggle('on', b.dataset.sc == scheme));
  segInd($('#sch'));
  drawMarks(lastM);
  nowMark();
}
function stop() {
  if (unsub) {
    unsub();
    unsub = null;
  }
  liveQ = null;
  liveUp = 1;
  liveMsg = 0;
  gap = null;
  mktPill();
}
function start() {
  const A = AD[cur.src];
  if (!A || !A.subscribe) return;
  stop();
  liveAt = Date.now();
  unsub = A.subscribe(
    cur,
    tf,
    b => {
      /* 记下最后一笔报价的时间（代理 / Binance 推送里带 qt；模拟数据用收到的时间），交给图表前去掉 */
      const now = Date.now(),
        l = bars[bars.length - 1];
      liveQ = b.qt || now;
      delete b.qt;
      mktPill();
      /* 图表库只收最后一根或更新的 */
      if (l && b.timestamp < l.timestamp) return;
      const miss =
        l && cur.src != 'demo' && missedBars(tf, l.timestamp, b.timestamp, liveMsg ? now - liveMsg : Infinity);
      liveMsg = now;
      if (miss) gap = { to: b.timestamp, at: now, n: 0 };
      l && b.timestamp === l.timestamp ? (bars[bars.length - 1] = b) : bars.push(b);
      chart.updateData(b);
      refresh();
      if (miss) {
        fillGap(gap);
        freshen();
      }
    },
    bars,
    up => {
      liveUp = up;
      mktPill();
    }
  );
}
/* 断线、睡眠之后缺了K线：把当前周期重取一遍接上（missedBars / joinBars 在 live.js）。取不到或代理的缓存还旧就隔一会儿再取，
   12 分钟还不行就算了（代理的缓存最长 10 分钟）。图上看着哪一段，补完还停在哪一段 */
let gap = null;
async function fillGap(g) {
  const it = cur,
    k = tf;
  let v = null;
  try {
    v = await AD[it.src].history(it, k);
  } catch (_) {}
  if (gap !== g) return;
  const all = joinBars(v, bars, g.to);
  if (!all) {
    if (Date.now() - g.at > 12 * 60e3) gap = null;
    else setTimeout(() => gap === g && fillGap(g), [3e3, 10e3][g.n++] || 30e3);
    return;
  }
  gap = null;
  const to = chart.getVisibleRange().realTo,
    at = to < bars.length && bars[Math.floor(to)].timestamp;
  ALL[k] = bars = all;
  chart.setOffsetRightDistance(RIN + RGAP);
  chart.applyNewData(bars);
  if (at) {
    const i = bars.findIndex(b => b.timestamp == at);
    if (i >= 0) chart.scrollByDistance((chart.getVisibleRange().realTo - i) * chart.getBarSpace());
  }
  setTimeout(legend, 30);
  refresh();
}
/* loadN：换品种、换数据源时上一次的历史可能还在路上，晚到的不要，不然会把别的品种的K线画到现在这个名下 */
let loadN = 0;
async function load() {
  const n = ++loadN;
  stop();
  stMsg('加载中…', 1);
  $('#st').innerHTML = '';
  ALL = {};
  C = {};
  if (cur.src == 'csv') ALL[tf] = cur.bars;
  else {
    const rs = await Promise.allSettled(TFS.map(k => AD[cur.src].history(cur, k)));
    if (n != loadN) return;
    TFS.forEach((k, i) => {
      const v = rs[i].value;
      if (rs[i].status == 'fulfilled' && v && v.length) ALL[k] = v;
    });
    /* 没配 eToro 密钥、也没自己选过数据源：先用 Yahoo（不记成用户的选择，配好密钥后自动换回来） */
    if (!Object.keys(ALL).length && cur.src == 'etoro' && cur.srcs.yahoo && !LS.get('src.' + cur.sym)) {
      if (!SRCOK) await loadSources();
      if (n != loadN) return;
      if (SRCOK && !SRCOK.etoro.ok) {
        cur.src = 'yahoo';
        toast('还没有配置 eToro 密钥，先用 Yahoo 的行情，期货报价约晚 10 分钟。可以在设置里换数据源', 'ml');
        wl();
        srcUI();
        return load();
      }
    }
  }
  /* 数据服务没有当前周期（如本地历史只有日/周/月线）：换到日线，没有日线就换到第一个有的周期 */
  if (!ALL[tf] && Object.keys(ALL).length) setTfBtn(ALL['1d'] ? '1d' : TFS.find(k => ALL[k]));
  if (!ALL[tf]) {
    stMsg(
      PROXY.has(cur.src)
        ? `${SRCN[cur.src]} 取不到数据：检查本地代理是否在运行、该数据服务是否可用（设置 → 数据源）。每 30 秒自动再试`
        : '无法连接实时接口：需在本地或自有服务器运行（预览页面禁止访问外部接口）'
    );
    morph($('#mx'), '');
    if (PROXY.has(cur.src)) setTimeout(() => n == loadN && load(), 30e3);
    return;
  }
  for (const k in ALL) C[k] = ctx(k, ALL[k]);
  show();
  loadTrades();
  if (TAB == 'ev') loadNews();
}
/* 实时推送只推进当前周期。别的周期收了新K线就把那个周期重取一遍，不然条件单顶上那排小格、入场条件的提醒会一直停在打开页面时的样子。
   只在实时开着、还有报价时取（休市不取）；取回来的还没有新的一根（代理有几分钟缓存）就先不换，下一分钟再看：
   那时最后一根的数可能是收盘前的，当成已收盘会算错 */
let frBusy = 0;
async function freshen() {
  if (frBusy || !live || !unsub || ['demo', 'csv', 'history'].includes(cur.src)) return;
  if (liveQ == null || Date.now() - liveQ > 20 * 60e3) return;
  const it = cur,
    src = cur.src,
    all = ALL,
    lastTs = b => b[b.length - 1].timestamp,
    due = TFS.filter(k => k != tf && all[k] && nxt(k, lastTs(all[k])) <= Date.now());
  if (!due.length) return;
  frBusy = 1;
  try {
    const rs = await Promise.allSettled(due.map(k => AD[src].history(it, k)));
    if (cur !== it || cur.src !== src || ALL !== all) return;
    let ch = 0;
    due.forEach((k, i) => {
      const v = rs[i].value;
      if (k == tf || !v || !v.length || lastTs(v) <= lastTs(all[k])) return;
      all[k] = v;
      C[k] = ctx(k, v);
      ch = 1;
    });
    if (ch) {
      entMemo.k = '';
      refresh();
    }
  } finally {
    frBusy = 0;
  }
}
setInterval(freshen, 60e3);
/* 只切换周期按钮的选中状态（不重新加载） */
function setTfBtn(k) {
  tf = k;
  document.querySelectorAll('#tfs button').forEach(b => b.classList.toggle('on', b.dataset.f == k));
  segInd($('#tfs'));
}
function show() {
  bars = ALL[tf];
  /* 当前数据服务没有的周期按钮变淡 */
  document
    .querySelectorAll('#tfs button')
    .forEach(b => b.classList.toggle('na', cur.src != 'csv' && !ALL[b.dataset.f]));
  /* 选中的是一笔交易时，换周期后接着选中它 */
  const keep = hlSel && /^[co]\|/.test(hlSel) ? hlSel : null,
    at = tf;
  if (keep) setTimeout(() => tf == at && hlKeep(keep), 60);
  clearHl();
  hideHover();
  volAvail(hasVol(bars));
  chart.setPriceVolumePrecision(cur.p, 0);
  /* 换数据时图表库回到最新K线，右侧留白按右侧面板的宽度设好，最新K线落在价格轴左边 */
  rinAnim++;
  RIN = safeR();
  chart.setOffsetRightDistance(RIN + RGAP);
  chart.applyNewData(bars);
  /* 指标结果要等图表库下一轮才算好，refresh 里画的图例拿到的还是上一个周期的数，算好后再画一次 */
  setTimeout(legend, 30);
  lastPx = null;
  refresh();
  mktPill();
  fitChart();
  loadAiLog();
  if (live) start();
}
/* 顶栏里的最新价：价格、本周期涨跌（相对上一根K线收盘）、数据来源；实时更新时价格短暂闪一下涨跌色。
   加载中、出错时在K线区域中间显示一条提示（stMsg），有数据后隐藏 */
let lastPx = null;
function stMsg(t, busy) {
  const n = $('#note');
  n.innerHTML = `${busy ? '<i class="spin"></i>' : ''}${t}`;
  n.hidden = false;
}
function hdr() {
  const st = $('#st');
  if (!bars.length) return;
  $('#note').hidden = true;
  if (!st.querySelector('.px')) {
    st.innerHTML = '<span class="px"></span><span class="chg"></span><span class="src"></span>';
    lastPx = null;
  }
  const b = bars[bars.length - 1],
    p = bars[bars.length - 2],
    f = v => v.toFixed(cur.p),
    chg = p ? b.close - p.close : 0,
    px = st.querySelector('.px'),
    c = st.querySelector('.chg'),
    sg = chg >= 0 ? '+' : '';
  /* 数据来源：模拟、CSV、本地历史在右边的状态标签上已经写着，这里不重复 */
  st.querySelector('.src').textContent = ['demo', 'csv', 'history'].includes(cur.src) ? '' : SRCN[cur.src] || '';
  px.textContent = f(b.close);
  /* 涨跌额包一层 <i>：窄屏顶栏第一行放不下时只留涨跌幅（CSS 里藏掉） */
  const ct = p
    ? `<small>${tf == '1d' ? '当日' : '本根'}</small> <i>${sg}${f(chg)}  </i>${sg}${((chg / p.close) * 100).toFixed(2)}%`
    : '';
  if (c.innerHTML !== ct) c.innerHTML = ct;
  c.title = `${TFN[tf]}最新这根K线，比上一根收盘涨跌多少${tf == '1d' ? '' : '，不是今日涨跌'}`;
  c.style.color = chg > 0 ? 'var(--up)' : chg < 0 ? 'var(--dn)' : 'var(--mu)';
  if (lastPx != null && b.close !== lastPx) {
    px.classList.remove('fu', 'fd');
    void px.offsetWidth;
    px.classList.add(b.close > lastPx ? 'fu' : 'fd');
  }
  lastPx = b.close;
}
function setLive(v) {
  live = v ? 1 : 0;
  $('#lv').classList.toggle('on', !!live);
  $('#lv').title = live ? '实时行情已连接，点击断开' : '连接实时行情';
  mktPill();
}
/* ===== 行情状态（顶栏价格右侧的小标签）：现在看到的是实时报价，还是已经休市 / 不是实时 =====
   - 实时开着：按最后一笔报价的时间判断。2 分钟内有报价 → “实时 · 交易中”；超过 2 分钟没有新报价 → “休市 · 最后报价 …”；连接断了 → “连接断了 · 正在重连”
     （休市时订阅只会收到一笔旧报价，代理把报价自带的时间一起推过来，所以一连上就能判断）；刚连上还没收到 → “连接中”。
   - 实时关着：看已加载的 15 分钟K线，最后一根结束已超过 30 分钟 → “休市 · 最后K线 …”，否则 → “非实时”（点“实时”接收报价）。
     Binance（加密货币全天交易）不判休市；模拟、CSV 另标。每秒刷新一次 */
let liveQ = null,
  liveAt = 0,
  liveUp = 1,
  liveMsg = 0;
function mktPill() {
  const el = $('#mkt');
  if (!el || !cur) return;
  const now = Date.now(),
    t = ts =>
      new Date(ts).toLocaleString('zh-CN', {
        month: 'numeric',
        day: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
        hour12: false,
      }),
    b15 = ALL['15m'],
    lastEnd = b15 && b15.length ? nxt('15m', b15[b15.length - 1].timestamp) : 0;
  let k, txt, tip;
  if (cur.src == 'demo') [k, txt, tip] = ['dim', '模拟数据', '随机模拟行情，仅用于演示'];
  else if (cur.src == 'csv') [k, txt, tip] = ['dim', '本地 CSV', '导入的历史数据，不是实时行情'];
  else if (cur.src == 'history') [k, txt, tip] = ['dim', '本地历史', '导入的长周期历史（日/周/月线），不是实时行情'];
  else if (live && unsub) {
    /* Yahoo 期货报价本身约延迟 10 分钟，判断休市的间隔放宽到 20 分钟 */
    const lag = cur.src == 'yahoo' ? 20 * 60e3 : 120e3;
    if (!liveUp)
      [k, txt, tip] = [
        'off',
        '连接断了 · 正在重连',
        '实时行情的连接断了，正在自动重连，连上前价格不更新、页面里的提醒也不响' +
          (PROXY.has(cur.src) ? '。一直连不上时，看看 MarketLens 是不是退出了' : ''),
      ];
    else if (liveQ == null)
      [k, txt, tip] =
        now - liveAt > 15e3
          ? ['off', '暂无报价', '已连接实时行情，但还没收到报价']
          : ['wait', '连接中…', '正在连接实时行情'];
    else if (now - liveQ < lag)
      [k, txt, tip] = [
        'on',
        cur.src == 'yahoo' ? '约晚 10 分钟 · 交易中' : '实时 · 交易中',
        '最后报价 ' +
          new Date(liveQ).toLocaleTimeString('zh-CN', { hour12: false }) +
          (cur.src == 'yahoo' ? '（Yahoo 期货报价约延迟 10 分钟）' : ''),
      ];
    else
      [k, txt, tip] = [
        'closed',
        '休市 · 最后报价 ' + t(liveQ),
        `超过 ${lag / 60e3} 分钟没有新报价：市场休市或报价暂停`,
      ];
  } else if (cur.src != 'binance' && lastEnd && now - lastEnd > (cur.src == 'yahoo' ? 45 : 30) * 60e3)
    [k, txt, tip] = [
      'closed',
      '休市 · 最后K线 ' + t(lastEnd),
      '最近的 15 分钟K线早已结束，市场应在休市中；点“实时”可确认',
    ];
  else [k, txt, tip] = ['off', '非实时', '显示的是加载时的数据；点顶栏“实时”接收实时报价'];
  el.className = 'mkt mkt-' + k;
  el.title = tip;
  if (el.textContent !== txt) el.innerHTML = `<i></i>${txt}`;
}
setInterval(mktPill, 1000);
function setTf(k) {
  if (!k || (k == tf && ALL[k])) return;
  if (cur.src != 'csv' && bars.length && !ALL[k]) {
    stMsg(`${SRCN[cur.src] || '当前数据源'}没有 ${k} 周期`);
    setTimeout(() => ($('#note').hidden = true), 2500);
    return;
  }
  setTfBtn(k);
  stop();
  ALL[k] ? show() : load();
}
/* 自选（左侧）：按 grp 分组（GRPS 决定顺序）；名称里“ · ”后面是数据来源（eToro、Binance），放到右侧小标签。
   顶栏显示当前品种名（点它开合自选），收起后的竖窄条显示品种代码 */
function wl() {
  $('#symb').textContent = cur.name.split(' · ')[0];
  $('#wls').textContent = cur.sym;
  srcUI();
  const gs = [...new Set(WL.map(w => w.grp))].sort(
    (a, b) => ((GRPS.indexOf(a) + 99) % 99) - ((GRPS.indexOf(b) + 99) % 99)
  );
  /* 不经本地代理打开（如 GitHub Pages）时不列只能经代理取数的品种 */
  const vis = w => LOCAL || !PROXY.has(w.src);
  $('#wl').innerHTML = gs
    .filter(g => WL.some(w => w.grp == g && vis(w)))
    .map(
      g =>
        `<div class="mh">${g}</div>` +
        WL.map((w, i) => [w, i])
          .filter(([w]) => w.grp == g && vis(w))
          .map(
            ([w, i]) =>
              `<button class="wi${w == cur ? ' on' : ''}" data-k="${i}" title="${w.name} · 数据：${SRCN[w.src]}${w.srcs ? '（设置里可换数据源）' : ''}"><span>${w.name}</span><i>${w.src == 'csv' ? '本地' : SRCN[w.src]}</i></button>`
          )
          .join('')
    )
    .join('');
}
/* ===== 整页布局 =====
   宽屏时K线铺满窗口，顶栏、左侧自选、右侧面板浮在上面。layout() 量出顶栏高度写进 --tbh，左侧自选占用的宽度写进 --L，
   右侧面板（收起时为图标条）占用的宽度写进 --R；价格轴随 --R 左移，K线让到价格轴左边（setRin）；
   主图顶部按顶栏高度留白（K线不钻到顶栏下面），并重排图例。两侧开合、专注模式、窗口或顶栏尺寸变化时调用。
   safeL / safeR / safeT：K线可见区域到图表容器左、右、上边的距离（像素），高亮定位、悬停信息卡按它们避让 */
const WIDE = () => matchMedia('(min-width:901px)').matches;
const safeL = () => (!WIDE() || FOCUS || WCOL ? 0 : $('#wlp').getBoundingClientRect().width + 16);
/* 2026-12-26 起顶栏、右侧面板、底部摘要都停靠在K线外面（见 dockR / layout），K线上方和右边不再有东西盖着，所以这两个恒为 0；
   函数留着：高亮定位、悬停信息卡、图例都按它们避让，以后再有浮在图上的东西改这里就行 */
const safeR = () => 0;
const safeT = () => 0;
/* 右侧停靠占用的宽度：面板展开时是面板，收起时是那一列图标；专注模式和窄屏为 0 */
const dockR = () => (!WIDE() || FOCUS ? 0 : (PCOL ? $('#rail') : $('#pn')).getBoundingClientRect().width);
let gapTop = 0;
function layout() {
  const rt = document.documentElement.style,
    tb = $('.top').offsetHeight,
    R = safeR();
  rt.setProperty('--tbh', tb + 'px');
  rt.setProperty('--L', safeL() + 'px');
  rt.setProperty('--R', R + 'px');
  rt.setProperty('--dr', dockR() + 'px');
  rt.setProperty('--sth', (!WIDE() || FOCUS ? 0 : $('#sum').offsetHeight) + 'px');
  if (!chart) return;
  axisCls();
  setRin(R);
  /* 主图上方留 40px 给图例（顶栏已经不压在图上，不用再按顶栏高度留）。
     图表库的 gap.top 是价格范围的比例：要让上方空出 M 像素，比例 = (M/h)(1+下方比例)/(1−M/h) */
  const h = chart.getSize('candle_pane').height,
    M = 40,
    g = WIDE() && h > M * 2 ? Math.max(0.2, ((M / h) * 1.1) / (1 - M / h)) : 0.2;
  if (Math.abs(g - gapTop) > 0.005) {
    gapTop = g;
    chart.setPaneOptions({ id: 'candle_pane', gap: { top: g, bottom: 0.1 } });
  }
  legend();
}
/* 给主图和各副图的价格轴元素加上 .yax（CSS 按 --R 平移、垫半透明底）；新加副图后要再调一次 */
function axisCls() {
  ['candle_pane', ...INDS.filter(n => on[n] && !MAIN.includes(n)).map(n => 'p_' + n)].forEach(id => {
    const d = chart.getDom(id, 'yAxis');
    if (!d || d.classList.contains('yax')) return;
    /* 新加的价格轴直接放到位，不播放平移过渡 */
    d.style.transition = 'none';
    d.classList.add('yax');
    void d.offsetWidth;
    d.style.transition = '';
  });
}
/* 价格轴左移的同时（CSS 过渡 0.34 秒），右侧价位标签层按 RIN 让到价格轴左边：
   正停在最新K线处时逐帧调整图表库的右侧留白，最新K线跟着价格轴移动；在看历史行情时不挪画面，面板下面的K线透过半透明底仍看得到，
   只逐帧重绘让标签跟上（右侧留白在下次换数据时按当前宽度设好，见 show） */
/* RGAP：最新K线右边留出的空白（像素），这块“还没走出来”的区域另铺底色，见 nowMark。
   右侧的价位标签（marks.js 的 fbLabels）就放在这块空白里，不盖住最新的K线，所以留得比较宽；窄屏放不下那么多，留窄一些（标签的字也小一号） */
const RGAP = matchMedia('(min-width:901px)').matches ? 164 : 110;
let RIN = 0,
  rinAnim = 0;
function setRin(to) {
  if (Math.abs(to - RIN) < 1 || !bars.length) {
    RIN = to;
    return;
  }
  const from = RIN,
    id = ++rinAnim,
    t0 = performance.now(),
    atEnd = chart.getVisibleRange().realTo >= bars.length;
  const step = now => {
    if (id !== rinAnim) return;
    const p = Math.min(1, (now - t0) / 340),
      e = 1 - Math.pow(1 - p, 3);
    RIN = from + (to - from) * e;
    if (atEnd) chart.setOffsetRightDistance(RIN + RGAP);
    else chart.scrollByDistance(0);
    if (p < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function setPcol(v) {
  PCOL = v ? 1 : 0;
  LS.set('pnCol', PCOL);
  document.body.classList.toggle('pcol', !!PCOL);
  layout();
}
function setWcol(v) {
  WCOL = v ? 1 : 0;
  LS.set('wlCol', WCOL);
  document.body.classList.toggle('wcol', !!WCOL);
  layout();
}
function setFocus(v) {
  FOCUS = v ? 1 : 0;
  document.body.classList.toggle('focus', !!FOCUS);
  document.querySelectorAll('.dd.open').forEach(x => x.classList.remove('open'));
  layout();
}
function init() {
  if (!window.klinecharts) {
    stMsg('图表库没加载出来，刷新一下试试');
    return;
  }
  chart = klinecharts.init('chart');
  regOverlays();
  /* 标注菜单：每项前面画该类标注在图上的样子 */
  const MKD = {
    sr: '现价上方、下方最近的各一条',
    far: '再远一些的支撑阻力',
    hl: '当前及更大周期的前高 / 前低',
    tr: '持仓的开仓价、止损、止盈',
    trc: '平掉的每一笔和它的盈亏',
    ar: '近期信号的位置（小三角）',
    at: '三角旁边写是什么信号',
    pl: '情景的入场 / 止损 / 目标',
    en: '条件单里那次触发：圈出K线，画止损到目标',
    ev: '非农、CPI、FOMC 等的公布时间',
    ss: '亚洲、欧洲、美国时段的底色（15m、1h）',
  };
  $('#mks').innerHTML =
    '<div class="mh">图上标注</div>' +
    Object.entries(MKN)
      .map(
        ([k, n]) =>
          `<button data-m="${k}" class="mi${MK[k] ? ' on' : ''}"><svg width="22" height="10" viewBox="0 0 22 10">${SW[k]}</svg><span class="mt">${n}<small>${MKD[k]}</small></span></button>`
      )
      .join('');
  $('#mks').onclick = e => {
    const bt = e.target.closest('[data-m]');
    if (bt) setMK(bt.dataset.m);
  };
  /* 顶栏下拉：点按钮开合，点菜单外关闭；菜单内可连续切换 */
  document.querySelectorAll('.dd>.ddb').forEach(
    b =>
      (b.onclick = e => {
        const d = b.parentElement,
          o = d.classList.contains('open');
        document.querySelectorAll('.dd.open').forEach(x => x.classList.remove('open'));
        if (!o) d.classList.add('open');
        e.stopPropagation();
      })
  );
  document.addEventListener('click', e => {
    if (!e.target.closest('.dd')) document.querySelectorAll('.dd.open').forEach(x => x.classList.remove('open'));
  });
  /* 打开设置时刷新“本地K线存储”、长周期历史的概况和各数据服务是否可用 */
  $('#setd .ddb').addEventListener('click', loadStoreInfo);
  $('#setd .ddb').addEventListener('click', loadSources);
  /* 数据源：切换后记在本地（按品种），重新加载 */
  $('#srcs').onclick = e => {
    const b = e.target.closest('[data-src]');
    if (!b || b.disabled || b.dataset.src == cur.src) return;
    cur.src = b.dataset.src;
    LS.set('src.' + cur.sym, cur.src);
    wl();
    load();
  };
  /* 图表尺寸随容器变化自动适配（之后副图位置会变，重排图例）；顶栏换行时高度变化，重新布局 */
  new ResizeObserver(() => {
    chart.resize();
    axisCls();
    legend();
  }).observe($('#chart'));
  new ResizeObserver(() => layout()).observe($('.top'));
  /* 底部摘要的高度变了（比如各周期方向从一行变两行、没数据时整条收起），K线区域跟着让 */
  new ResizeObserver(() => layout()).observe($('#sum'));
  /* 自选：点一项切换品种；顶栏的品种名、自选标题的按钮、收起后的竖窄条都可开合自选 */
  $('#wl').onclick = e => {
    const b = e.target.closest('[data-k]');
    if (!b || WL[+b.dataset.k] == cur) return;
    cur = WL[+b.dataset.k];
    if (cur.src != 'csv') LS.set('sym', cur.sym);
    wl();
    load();
    /* 窄屏：选完品种把自选收起来，直接看到K线 */
    if (!WIDE()) setWcol(1);
  };
  /* 面板收起 / 展开、专注模式；图标条上点某一页的图标直接展开到那一页。打开页面时直接是上次的状态，不播放收起动画 */
  document.body.classList.add('boot');
  document.body.classList.toggle('pcol', !!PCOL);
  document.body.classList.toggle('wcol', !!WCOL);
  setTimeout(() => document.body.classList.remove('boot'), 400);
  $('#symb').onclick = () => setWcol(!WCOL);
  $('#wcol').onclick = () => setWcol(1);
  $('#wlr').onclick = () => setWcol(0);
  $('#rail').onclick = e => {
    const b = e.target.closest('[data-tab],#pexp');
    if (!b) return;
    if (b.dataset.tab) setTab(b.dataset.tab);
    setPcol(0);
  };
  $('#focb').onclick = () => setFocus(1);
  $('#focx').onclick = () => setFocus(0);
  /* 点击反馈：按下可点的元素时外圈扩散一圈光晕（.tap，动画结束后移除），配合 CSS 里按下缩小、松开回弹 */
  document.addEventListener('pointerdown', e => {
    const t = e.target.closest && e.target.closest('button,.btn,.sg,.lvr,.sc,.wi,.selt');
    if (!t || t.disabled) return;
    t.classList.remove('tap');
    void t.offsetWidth;
    t.classList.add('tap');
  });
  document.addEventListener('animationend', e => /^tap/.test(e.animationName) && e.target.classList.remove('tap'));
  /* 按下鼠标或滚轮时停止选中交易后的缩放过渡，交给用户操作 */
  $('#chart').addEventListener('mousedown', e => {
    downXY = [e.clientX, e.clientY];
    fitAnim++;
  });
  $('#chart').addEventListener('wheel', () => fitAnim++, { passive: true });
  /* 悬停：信息卡挂在图表容器里；十字光标移动时更新内容，鼠标移动时更新位置，离开图表时隐藏 */
  ['hov', 'lgd'].forEach(id => {
    const el = document.createElement('div');
    el.id = id;
    $('#chart').appendChild(el);
  });
  chart.subscribeAction('onCrosshairChange', onHover);
  $('#chart').addEventListener('mousemove', e => {
    const r = $('#chart').getBoundingClientRect();
    hovXY = [e.clientX - r.left, e.clientY - r.top];
    placeHover();
  });
  $('#chart').addEventListener('mouseleave', hideHover);
  $('#chart').addEventListener('click', e => {
    if (!downXY || Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 4 || Date.now() - ovHit < 400) return;
    if (hlSel) clearHl();
  });
  $('#tfs').innerHTML = TFS.map(k => `<button data-f="${k}" class="${k == tf ? 'on' : ''}">${k}</button>`).join('');
  $('#tfs').onclick = e => setTf(e.target.dataset.f);
  segInd($('#tfs'));
  /* 选中项：点文字重新定位到选中的K线，✕ 取消。
     快捷键：Esc 依次关菜单 → （复盘/回测面板开着时由面板自己处理）→ 取消选中 → 退出专注模式；[ 开合左侧自选；] 开合右侧面板；F 专注模式；B 回测 */
  $('#selp .selt').onclick = () => hlLoc && hlLoc();
  $('#selp .selx').onclick = clearHl;
  document.addEventListener('keydown', e => {
    if (e.ctrlKey || e.metaKey || e.altKey || (e.target.closest && e.target.closest('input,textarea,select'))) return;
    if (e.key == 'Escape') {
      if ($('.dd.open')) return document.querySelectorAll('.dd.open').forEach(x => x.classList.remove('open'));
      if ($('#rvm.open') || $('#btm.open')) return;
      if (hlSel) return clearHl();
      if (FOCUS) setFocus(0);
      return;
    }
    if ($('#rvm.open') || $('#btm.open')) return;
    if (e.key == 'b' || e.key == 'B') return openBacktest();
    if (!WIDE()) return;
    if (e.key == '[') setWcol(!WCOL);
    else if (e.key == ']') setPcol(!PCOL);
    else if (e.key == 'f' || e.key == 'F') setFocus(!FOCUS);
  });
  /* 指标菜单每个按钮前画该指标的配色小样，和图上一致 */
  const isw = k => {
    const s = INDSTY[k];
    if (!s) return '';
    return `<svg width="18" height="10" viewBox="0 0 18 10">${s.lines
      .slice(0, 3)
      .map(([c, w, st], j, a) => {
        const y = a.length == 1 ? 5 : 2 + (j * 6) / (a.length - 1);
        return `<path d="M0 ${y}h18" style="stroke:${c};stroke-width:${Math.max(1.4, w)}${st ? ';stroke-dasharray:3 2' : ''}"/>`;
      })
      .join('')}</svg>`;
  };
  /* 指标菜单分“主图 / 副图”两组，每项写明参数 */
  const IND_D = {
      MA: '均线 5 / 10 / 30 / 60',
      EMA: '20 / 50，与金叉死叉信号一致',
      BOLL: '布林带 20, 2',
      VOL: '成交量',
      MACD: '12 / 26 / 9',
      RSI: '14，与分析一致',
      KDJ: '9 / 3 / 3',
    },
    mi = k =>
      `<button class="mi" data-i="${k}">${isw(k) || '<svg width="18" height="10"></svg>'}<span class="mt">${k}<small>${IND_D[k]}</small></span></button>`;
  $('#ins').innerHTML =
    `<div class="mh">主图</div>${MAIN.map(mi).join('')}` +
    `<div class="mh">副图</div>${INDS.filter(k => !MAIN.includes(k))
      .map(mi)
      .join('')}`;
  $('#ins').onclick = e => {
    const bt = e.target.closest('[data-i]'),
      k = bt && bt.dataset.i;
    if (!k || bt.disabled) return;
    tog(k);
    if (k == 'VOL') volPref = !!on.VOL;
    if (k === hlAuto) hlAuto = null;
    /* 记下自己开的指标（点信号时临时带出来的那个不算；没有成交量时被拿掉的 VOL 按原来的选择记） */
    LS.set(
      'inds',
      INDS.filter(n => (n == 'VOL' ? volPref : on[n] && n !== hlAuto))
    );
  };
  /* 设置：主题用四个小圆片直接选；涨跌配色两项分段 */
  $('#thm').innerHTML = Object.keys(TH)
    .map(k => `<button data-th="${k}" title="${TH[k]}" style="--a:${THC[k][0]};--b:${THC[k][1]}"></button>`)
    .join('');
  $('#thm').onclick = e => {
    const b = e.target.closest('[data-th]');
    if (!b) return;
    theme = b.dataset.th;
    LS.set('theme', theme);
    style();
  };
  $('#sch').innerHTML = '<button data-sc="intl">绿涨红跌</button><button data-sc="cn">红涨绿跌</button>';
  $('#sch').onclick = e => {
    const b = e.target.closest('[data-sc]');
    if (!b || b.dataset.sc == scheme) return;
    scheme = b.dataset.sc;
    LS.set('scheme', scheme);
    style();
  };
  /* 面板透明度：通透 / 适中 / 不透明（不透明同时关掉背景模糊，较老的电脑更流畅） */
  const GL = { clear: '通透', mid: '适中', solid: '不透明' },
    setGlass = k => {
      if (!GL[k]) k = 'mid';
      LS.set('glass', k);
      document.documentElement.dataset.glass = k;
      document.querySelectorAll('#gls [data-gl]').forEach(b => b.classList.toggle('on', b.dataset.gl == k));
      segInd($('#gls'));
    };
  $('#gls').innerHTML = Object.entries(GL)
    .map(([k, n]) => `<button data-gl="${k}">${n}</button>`)
    .join('');
  $('#gls').onclick = e => {
    const b = e.target.closest('[data-gl]');
    if (b) setGlass(b.dataset.gl);
  };
  setGlass(LS.get('glass', 'mid'));
  style();
  /* 默认开着的指标：EMA 20 / 50（各周期的方向就是按这两条判断的）和成交量。开关记在本地，下次打开还是上次的样子 */
  LS.get('inds', ['EMA', 'VOL'])
    .filter(k => INDS.includes(k))
    .forEach(k => tog(k));
  volPref = !!on.VOL;
  $('#lv').onclick = () => {
    setLive(!live);
    live ? start() : stop();
  };
  $('#csv').onchange = e => {
    /* 选好文件后收起设置菜单 */
    const fl = e.target.files[0];
    document.querySelectorAll('.dd.open').forEach(x => x.classList.remove('open'));
    if (!fl) return;
    fl.text().then(tx => {
      const o = [];
      tx.split(/\r?\n/).forEach(ln => {
        const c = ln.split(/[,;\t]/);
        if (c.length < 5 || isNaN(+c[1])) return;
        const ts = /^\d+$/.test(c[0].trim()) ? (+c[0] < 1e12 ? +c[0] * 1e3 : +c[0]) : Date.parse(c[0]);
        if (isNaN(ts)) return;
        o.push({ timestamp: ts, open: +c[1], high: +c[2], low: +c[3], close: +c[4], volume: +c[5] || 0 });
      });
      o.sort((a, b) => a.timestamp - b.timestamp);
      if (o.length < 60) {
        stMsg('CSV 至少需要 60 行有效数据（列：时间,开,高,低,收,量）');
        return;
      }
      const it = { sym: 'CSV', name: 'CSV 导入', src: 'csv', p: o[0].close < 10 ? 4 : 2, bars: o, grp: '本地' };
      WL.push(it);
      cur = it;
      wl();
      load();
    });
    e.target.value = '';
  };
  let wasWide = WIDE();
  addEventListener('resize', () => {
    /* 跨过宽屏 / 窄屏的分界：“位置”摘要要换地方（底部一行 ↔ 分析页最上面），重画一次面板 */
    if (wasWide != WIDE()) {
      wasWide = WIDE();
      if (bars.length) refresh();
      layout();
    }
    fitChart();
    chart.resize();
    segInd($('#tfs'));
    segInd($('#pnt'));
  });
  layout();
  /* 上次开着预警：打开页面时直接进入实时模式继续监控 */
  if (AL.on) setLive(1);
  initPanel();
  wl();
  /* 地址里带了周期：把周期按钮也点亮 */
  if (tf != '1d') setTfBtn(tf);
  load();
  loadSources();
  loadEvents();
  ciStatus();
  loadJournal();
}
init();

/* ===== 数据源（设置菜单）：当前品种可切换的数据服务；可用性来自本地代理 /api/sources ===== */
async function loadSources() {
  if (!LOCAL) return;
  try {
    SRCOK = await (await fetch('/api/sources')).json();
  } catch {
    SRCOK = null;
  }
  srcUI();
  const sets = (SRCOK && SRCOK.history.sets) || [];
  $('#histinfo').innerHTML = sets.length
    ? sets
        .map(
          s =>
            `<div>${s.name}：${s.count.toLocaleString()} 根日线 <span class="mu">${fmt('1d', s.from)} → ${fmt('1d', s.to)}</span></div>`
        )
        .join('')
    : '暂无（npm run import 导入）';
}
/* 不可用的服务按钮置灰，悬停显示原因 */
function srcUI() {
  const el = $('#srcs'),
    t = $('#srct');
  if (!cur.srcs) {
    el.innerHTML = `<button class="on" disabled>${SRCN[cur.src] || '—'}</button>`;
    segInd(el);
    t.textContent = cur.src == 'demo' ? '模拟品种只有模拟数据' : cur.src == 'csv' ? '导入的 CSV 数据' : '';
    return;
  }
  const why = s =>
    !LOCAL && PROXY.has(s)
      ? '需经本地代理（127.0.0.1）打开'
      : !SRCOK
        ? ''
        : s == 'etoro' && !SRCOK.etoro.ok
          ? '未配置 eToro 密钥（.env）'
          : s == 'history' && !SRCOK.history.sets.some(x => x.name == cur.srcs.history)
            ? `未导入：npm run import -- --source … --name ${cur.srcs.history}`
            : '';
  el.innerHTML = Object.keys(cur.srcs)
    .map(s => {
      const w = why(s);
      return `<button data-src="${s}" class="${s == cur.src ? 'on' : ''}"${w ? ' disabled' : ''} title="${w || SRCT[s]}">${SRCN[s]}</button>`;
    })
    .join('');
  segInd(el);
  t.textContent = SRCT[cur.src] || '';
}

/* 设置菜单里的“本地K线存储”：代理把每次拉到的 eToro K线存在本机，这里列出各周期已积累的根数和起始时间 */
async function loadStoreInfo() {
  const el = $('#storeinfo');
  if (!LOCAL) {
    el.textContent = '需通过本地代理打开';
    return;
  }
  try {
    const list = await (await fetch('/api/store')).json();
    if (!list.length) {
      el.textContent = '暂无，打开 eToro 品种后开始积累';
      return;
    }
    const order = TFS.slice().reverse();
    el.innerHTML = list
      .sort((a, b) => a.instrumentId - b.instrumentId || order.indexOf(a.interval) - order.indexOf(b.interval))
      .map(
        s =>
          `<div>#${s.instrumentId} ${s.interval}：${s.count.toLocaleString()} 根 <span class="mu">自 ${fmt(s.interval, s.from)}</span></div>`
      )
      .join('');
  } catch {
    el.textContent = '读取失败（代理未运行？）';
  }
}
