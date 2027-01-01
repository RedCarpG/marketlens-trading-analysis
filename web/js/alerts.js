/* 价格预警与弹出提示 */
/* ===== 预警接口（下一步实现）：Alerts.register(fn) 注册通知渠道，新信号出现在最新已收盘K线时触发 ===== */
const Alerts = {
  rules: [],
  notifiers: [],
  register(f) {
    this.notifiers.push(f);
  },
  emit(sig, ctx) {
    this.notifiers.forEach(f => {
      try {
        f(sig, ctx);
      } catch (e) {
        console.error(e);
      }
    });
  },
};
Alerts.register((s, c) => console.log('[signal]', c.symbol, c.tf, s.t));
/* ===== 价格预警：关键价位 / 情景触发与失效 / 接近我的止损止盈（重要经济事件的提醒在 events.js，共用这里的布防与发出） =====
   只监控当前品种和周期（入场条件看日线、4 小时、1 小时和当前周期），需页面保持打开；开启时自动连接实时行情。每次刷新（实时推送约每 300ms 一次）检查一遍。
   去重：每个提醒有“布防”状态——第一次见到时若已在触发范围内则不提醒（作为基准），触发后要离开足够远才重新布防；
   切换品种/周期时清空状态重新建立基准，避免一打开就被历史状态刷屏 */
/* en：入场条件凑齐；ck：开仓体检（新开一笔时对照我的守则，见 journal.js 的 checkNewPositions）；ml：我画的线 */
let AL = { on: 0, en: 1, lv: 1, sc: 1, sl: 1, ev: 1, ck: 1, ml: 1, ...LS.get('alerts', {}) },
  /* 预警记录：存在浏览器本地（marketlens.allog），新的在前，最多 AL_MAX 条；整理和“之后怎样了”的判定在 core/alertlog.js */
  alLog = normLog(LS.get('allog', [])),
  alArm = {},
  alSc = null,
  alKey = '',
  /* 入场条件说过哪些触发：按品种记，换周期不清（几个周期一直都在看），见 core/alertrules.js 的 entryAlerts */
  alEn = {},
  alEnKey = '';
function alArmCheck(k, near, far, msg, kind, say) {
  if (armStep(alArm, k, near, far)) alFire(msg, kind, say);
}
function evalAlerts(m) {
  if (!AL.on || !m || cur.src == 'csv' || !bars.length) return;
  const now = bars[bars.length - 1].close,
    x = m.t.a.a,
    key = cur.sym + '|' + tf;
  const ek = cur.sym + '|' + cur.src;
  if (!alKey || alEnKey !== ek) {
    alEnKey = ek;
    alEn = {};
  }
  if (alKey !== key) {
    alKey = key;
    alArm = {};
    alSc = null;
  }
  /* 入场条件凑齐：和分析页条件单同一份结果（entryCheck），条件单顶上那排小格的几个周期都看 */
  const done = new Set();
  if (AL.en)
    entryAlerts({ ...entOthers(now), [tf]: entryCheck({ tf, m, px: now }) }, alEn).forEach(h => {
      const s = entryText(h, { sym: cur.sym, name: ciName(), dp: cur.p });
      if (h.T == tf) done.add(entryKey(h.e.steps.candle.trig));
      alFire(s.text, s.kind, s.say, s.ck, { tf: h.T, go: h.T });
    });
  /* 关键价位和情景：判定和句子与代理的常驻预警共用（core/alertrules.js） */
  const st = { arm: alArm, sc: alSc };
  alCheck(m, tf, now, st, { lv: AL.lv, sc: AL.sc, dp: cur.p }).forEach(h => {
    if (h.type == 'sc' && done.has(entryKey(h.g))) return; // 同一根K线刚说过条件凑齐，不再弹一条情景触发
    const s = alText(h, { sym: cur.sym, name: ciName(), T: tf, px: now, dp: cur.p });
    alFire(s.text, s.kind, s.say, s.ck, h.type == 'lv' ? { lp: h.l.p, atr: x } : null);
  });
  alSc = st.sc;
  /* 我画的线：和关键价位同一套布防（进入 ±0.15 ATR 提醒，离开 0.5 ATR 后重新布防），交给 Cirra 时也归到关键价位 */
  if (AL.ml)
    lineCheck(myLines(), now, x, alArm).forEach(l => {
      const s = lineText(l, { sym: cur.sym, name: ciName(), T: tf, px: now, dp: cur.p });
      alFire(s.text, s.kind, s.say, s.ck, { ty: 'ml', lp: l.p, atr: x });
    });
  /* 我的止损/止盈：进入 0.5 ATR 提醒，离开 1 ATR 后重新布防。判定和句子与代理的持仓看守共用（core/alertrules.js）；
     “触及约多少钱”只加在页面的弹窗里，交给 Cirra 的那句没有金额 */
  if (AL.sl && TR && TR.sym === cur.sym)
    slCheck(TR.open, now, x, alArm).forEach(h => {
      const pl = (h.v - h.p.openRate) * (h.p.isBuy ? 1 : -1) * h.p.units,
        s = slText(h, { sym: cur.sym, name: ciName(), px: now, x, dp: cur.p, extra: `触及约 ${money(pl)}` });
      alFire(s.text, s.kind, s.say, s.ck);
    });
}
/* 发出提醒：页面左下角弹出提示 + 系统通知（已授权时）+ 记入预警记录 + 交给桌宠 Cirra（勾选了这一类时，见 cirra.js）；
   不在预警页时“预警”标签计未读。say 为给 Cirra 念的短句（没有时念 text），ck 为交给她的类型（决定表情，默认同 kind）。
   ex：go 点弹窗或系统通知时切到哪个周期的分析页；其余是记录里多带的东西——tf 不是当前周期时另给，ty 记录的类型（不给时从 ck 推出来），价位类另给 lp 价位、atr 当时的 ATR，之后用来判定怎样了 */
let alSeq = 0;
function alFire(text, kind, say, ck = kind, ex) {
  const t = Date.now(),
    b = bars.length ? bars[bars.length - 1] : null;
  alLog = logAdd(alLog, {
    id: t.toString(36) + '-' + (alSeq++).toString(36),
    t,
    sym: cur.sym,
    tf: (ex && ex.tf) || tf,
    ty: (ex && ex.ty) || alTyOf(ck),
    kind,
    text,
    px: b ? b.close : null,
    dp: cur.p,
    src: cur.src,
    ...(ex && ex.lp != null && b ? { lp: ex.lp, atr: ex.atr, bt: b.timestamp } : null),
  });
  LS.set('allog', alLog);
  if (TAB != 'al') alNew++;
  const go = ex && ex.go ? alGo(cur.sym, ex.go) : null;
  toast(text, kind, go);
  sysNotify(text, go);
  cirraSay(say || text, ck, (ex && ex.tf) || tf);
}
/* 系统通知：没允许、浏览器不支持或发不出时返回 null */
function sysNotify(text, go) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return null;
  try {
    const n = new Notification('MarketLens 预警', { body: text, tag: text });
    if (go)
      n.onclick = () => {
        window.focus();
        go();
        n.close();
      };
    return n;
  } catch (_) {
    return null;
  }
}
/* 会怎么提醒：总开关下面那一行。warn 时用醒目的颜色 */
function alHow() {
  if (!('Notification' in window)) return { warn: 1, text: '只在这个页面里弹窗（浏览器不支持系统通知）' };
  const p = Notification.permission;
  if (p === 'granted') return { text: '页面弹窗 + 系统通知' };
  if (p === 'denied') return { warn: 1, text: '只在这个页面里弹窗。系统通知被浏览器关掉了，在地址栏左边的网站设置里改成允许' };
  return { text: '页面弹窗；点“试一次”或打开预警时，会问你要不要允许系统通知' };
}
/* 试一次：和真的预警走同样的弹窗、系统通知，不进预警记录，也不交给 Cirra（她那块有自己的“试一下”）。
   结果写在按钮下面：系统通知有没有交出去以浏览器的 show / error 为准，电脑的勿扰模式挡掉的看不出来，所以请用户自己确认 */
let alTry = '';
async function alTest() {
  if ('Notification' in window && Notification.permission === 'default')
    try {
      await Notification.requestPermission();
    } catch (_) {}
  const text = `试一次：${cur.name} 的提醒会这样弹出来`;
  toast(text, 'ml');
  const n = sysNotify(text + ' · ' + new Date().toLocaleTimeString('zh-CN', { hour12: false })),
    bad = 'Notification' in window && Notification.permission === 'granted' ? '系统通知没发出去' : '系统通知没开';
  const say = t => {
    alTry = t;
    alRedraw();
  };
  if (!n) return say(`左下角弹了一条；${bad}，页面不在眼前时你会错过。`);
  say('左下角弹了一条，系统通知正在发…');
  n.onshow = () => say('左下角弹了一条，系统通知也发出去了。没看到或没听到声音，检查电脑的通知设置和勿扰模式。');
  n.onerror = () => say('左下角弹了一条；系统通知没发出去，检查电脑的通知设置。');
}
/* 点提醒：还在看这个品种时，切到那个周期、展开分析页（条件单在最上面） */
const alGo = (sym, T) => () => {
  if (cur.sym != sym) return;
  setPcol(0);
  setTab('an');
  setTf(T);
};
function toast(text, kind, go) {
  let box = $('#toasts');
  if (!box) {
    box = document.createElement('div');
    box.id = 'toasts';
    document.body.appendChild(box);
  }
  /* 滑入；点击或 10 秒后先淡出再移除 */
  const el = document.createElement('div'),
    bye = () => {
      if (el.classList.contains('out')) return;
      el.classList.add('out');
      setTimeout(() => el.remove(), 220);
    };
  el.className = 'toast t-' + kind;
  el.textContent = text;
  el.onclick = () => {
    bye();
    if (go) go();
  };
  box.prepend(el);
  setTimeout(bye, 10000);
}
/* 开关预警：开启时申请通知权限（必须在点击里调用），并自动打开实时行情 */
async function setAlertsOn(v) {
  AL.on = v ? 1 : 0;
  LS.set('alerts', AL);
  alKey = '';
  if (v) {
    if ('Notification' in window && Notification.permission === 'default')
      try {
        await Notification.requestPermission();
      } catch (_) {}
    if (!live && AD[cur.src] && AD[cur.src].subscribe) $('#lv').click();
  }
  refresh();
}

/* ===== 预警记录：价位类的补一句“之后怎样了” =====
   只看当前品种、当前数据源、K线已经加载的周期（lvOutcome 还会核对当时的价格在不在那根K线里）。
   有了结论（反弹 / 突破 / 未定）就写进记录存起来，以后换了品种、K线不在了也看得到；还在看的不存，来了新K线再算。
   模拟行情每次打开页面都重新生成，只判定这次打开以后记下的。alWait：记录 id → 还在看的结果，给面板显示 */
const AL_T0 = Date.now();
let alWait = {},
  alOSig = '';
function alOutcomes() {
  if (!bars.length || cur.src == 'csv') return;
  const last = bars[bars.length - 1],
    sig = [cur.sym, cur.src, tf, bars.length, last.timestamp, alLog.length, alLog.length ? alLog[0].id : ''].join('|');
  if (sig === alOSig) return;
  alOSig = sig;
  alWait = {};
  const cl = {};
  let ch = 0;
  for (const r of alLog) {
    if (r.o || r.lp == null || r.sym != cur.sym || r.src != cur.src || !ALL[r.tf]) continue;
    if (cur.src == 'demo' && r.t < AL_T0) continue;
    const o = lvOutcome(r, cl[r.tf] || (cl[r.tf] = closed(r.tf, ALL[r.tf])));
    if (!o) continue;
    if (o.st == 'wait') alWait[r.id] = o;
    else {
      r.o = o.st;
      r.ok = o.k;
      if (o.both) r.ob = 1;
      ch = 1;
    }
  }
  if (ch) LS.set('allog', alLog);
}
/* 预警页“预警记录”的筛选（alF：all 或某个类型）、一次显示多少条（alShow）、清空（要点两次：第一次点完按钮变成“再点一次清空”，4 秒内有效） */
let alF = 'all',
  alShow = 30,
  alClr = 0;
function alClear() {
  if (Date.now() - alClr > 4000) {
    alClr = Date.now();
    setTimeout(alRedraw, 4100);
  } else {
    alClr = 0;
    alLog = [];
    alWait = {};
    alF = 'all';
    alShow = 30;
    LS.set('allog', alLog);
  }
  alRedraw();
}
function alRedraw() {
  if (typeof pane == 'function' && pane('al')) morph(pane('al'), alPanel());
}

/* ===== 我画的线 =====
   用户自己定的价位线，按品种存在浏览器本地（marketlens.mylines：{ 品种: [{ id, p, t }] }），换周期也在；图上由 drawMarks 画出来。
   加线：预警页输入价格，或者点“在图上点”以后在K线图上点一下（按住 Alt 点图也行）；删：预警页那一行的 ✕。
   到价的判定和句子在 core/alertlog.js，由上面的 evalAlerts 发出 */
let MLN = LS.get('mylines', {}),
  mlPick = 0;
if (!MLN || typeof MLN != 'object' || Array.isArray(MLN)) MLN = {};
const myLines = () => normLines(MLN[cur.sym]);
function mlSave(lines) {
  if (lines.length) MLN[cur.sym] = lines;
  else delete MLN[cur.sym];
  LS.set('mylines', MLN);
  refresh();
}
function mlAdd(p) {
  const r = addLine(myLines(), p, Date.now(), cur.p);
  if (!r.added) return toast(r.reason, 'ml'), false;
  mlSave(r.lines);
  /* 总开关关着时线照样画，但不会响：当场说一声，免得以为加好了就会提醒 */
  if (!AL.on) toast('线加好了，但预警没开，到价不会响。点这里打开', 'ml', () => setAlertsOn(1));
  return true;
}
function mlDel(id) {
  delete alArm['ml|' + id];
  mlSave(myLines().filter(l => l.id != id));
}
/* 输入框里的价格（预警页）：加上了就清空输入框 */
function mlAddInput() {
  const el = $('#mlp');
  if (el && el.value.trim() !== '' && mlAdd(el.value)) el.value = '';
  else if (el) el.focus();
}
/* 进 / 出“在图上点一下”：鼠标变十字，顶上一条提示；窄屏时把K线图滚到眼前 */
function mlPickOn(v) {
  mlPick = v && bars.length && cur.src != 'csv' ? 1 : 0;
  document.body.classList.toggle('mlpick', !!mlPick);
  let h = $('#mlh');
  if (mlPick && !h) {
    h = document.createElement('div');
    h.id = 'mlh';
    h.className = 'glass';
    h.innerHTML = '在K线图上点一下，就在那个价位加一条线<button title="不加了（Esc）">取消</button>';
    h.querySelector('button').onclick = () => mlPickOn(0);
    document.body.appendChild(h);
  }
  if (h) h.hidden = !mlPick;
  if (mlPick && !WIDE()) $('#chart').scrollIntoView({ behavior: 'smooth', block: 'center' });
  alRedraw();
}
/* 图上点一下：在捕获阶段先接住（比 app.js 里“点空白取消选中”早），只认主图范围内、没有拖动的点击 */
document.addEventListener(
  'click',
  e => {
    if (!(mlPick || e.altKey) || !e.target.closest || !e.target.closest('#chart')) return;
    if (!chart || !bars.length || cur.src == 'csv') return;
    if (downXY && Math.hypot(e.clientX - downXY[0], e.clientY - downXY[1]) > 4) return;
    const r = $('#chart').getBoundingClientRect(),
      sz = chart.getSize('candle_pane'),
      y = e.clientY - r.top - sz.top;
    if (y < 0 || y > sz.height) return;
    e.stopPropagation();
    const pt = chart.convertFromPixel([{ x: e.clientX - r.left, y }], { paneId: 'candle_pane' })[0];
    if (pt && pt.value > 0) mlAdd(pt.value);
    mlPickOn(0);
  },
  true
);
document.addEventListener(
  'keydown',
  e => {
    if (e.key != 'Escape' || !mlPick) return;
    e.stopImmediatePropagation();
    mlPickOn(0);
  },
  true
);
