/* 价位和情景预警的判定与句子（纯计算）：页面 alerts.js 和代理 server/watch.js 共用，规则只有这一份 */
/* 周期念出来的说法 */
const TFN = { '15m': '15 分钟', '1h': '1 小时', '4h': '4 小时', '1d': '日线', '1w': '周线', '1M': '月线' };
/* 去重：每个提醒有“布防”状态——第一次见到时若已在触发范围内则不提醒（作为基准），触发后要离开足够远才重新布防。返回这次是否该提醒 */
function armStep(arm, k, near, far) {
  if (!(k in arm)) {
    arm[k] = !near;
    return false;
  }
  if (arm[k] && near) {
    arm[k] = false;
    return true;
  }
  if (!arm[k] && far) arm[k] = true;
  return false;
}
/* m：analyzeMTF 的结果；px：最新价；st：{ arm, sc } 上次的状态（原地更新，sc 为 null 时这次只建立基准）；
   opt：lv / sc 开关，dp 价格小数位。返回这次该发的提醒 */
function alCheck(m, T, px, st, { lv = 1, sc = 1, dp = 2 } = {}) {
  const x = m.t.a.a,
    out = [];
  /* 关键价位：所有关键价位（isKey，不只图上画的每侧 3 条——价格移动后显示的那几条会变，只看它们会漏掉“重新布防”）
     进入 ±0.15 ATR 提醒，离开 0.5 ATR 后重新布防 */
  if (lv)
    m.L.filter(l => isKey(l, T)).forEach(l => {
      const d = Math.abs(px - l.p);
      if (armStep(st.arm, 'lv|' + l.p.toFixed(dp), d <= x * 0.15, d >= x * 0.5)) out.push({ type: 'lv', l });
    });
  /* 情景：新出现的“已触发”，以及已触发 → 失效/已到目标/被反向触发取代 */
  if (sc) {
    const now = {};
    m.sc
      .flatMap(c => c.trigs)
      .forEach(g => {
        const k = g.kind + '|' + g.dir + '|' + g.ts;
        now[k] = g.state;
        if (!st.sc) return;
        const p = st.sc[k];
        if (!p && g.state == '已触发') out.push({ type: 'sc', g });
        else if (p == '已触发' && g.state != '已触发') out.push({ type: 'scx', g });
      });
    st.sc = now;
  }
  return out;
}
/* 持仓的止损 / 止盈（页面 alerts.js 和代理 server/poswatch.js 共用）：价格进入 0.5 个 ATR 提醒，离开 1 个 ATR 后重新布防。
   open：持仓 [{ id, sl, tp }]（没设的为 0）；px 最新价；x ATR；arm 布防状态（原地更新）。
   离现价超过 30% 的是 eToro 默认的远端止损，不看。返回这次该提醒的 [{ p 持仓, n '止损' | '止盈', v 那个价位, d 相距多少 }] */
function slCheck(open, px, x, arm) {
  const out = [];
  for (const p of open)
    for (const [v, n] of [
      [p.sl, '止损'],
      [p.tp, '止盈'],
    ]) {
      if (!(v > 0) || !(px > 0) || !(x > 0) || Math.abs(v - px) / px > 0.3) continue;
      const d = Math.abs(px - v);
      if (armStep(arm, 'sl|' + p.id + '|' + n, d <= x * 0.5, d >= x)) out.push({ p, n, v, d });
    }
  return out;
}
/* 那一条的文字。extra 是页面加在括号里的后半句（“触及约多少钱”）：金额只在页面的弹窗里，say 里没有，不交给 Cirra */
function slText(h, { sym, name, px, x, dp = 2, extra = '' }) {
  const f = v => v.toFixed(dp),
    k = (h.d / x).toFixed(1);
  return {
    text: `${sym} 价格 ${f(px)} 接近我的${h.n} ${f(h.v)}（相距 ${k} ATR${extra ? '，' + extra : ''}）`,
    say: `${name} 离你的${h.n} ${f(h.v)} 只差 ${k} 个 ATR`,
    kind: h.n == '止损' ? 'dn' : 'up',
    ck: h.n == '止损' ? 'dn' : 'up',
  };
}
/* 一条提醒的文字：text 弹窗用，say 给 Cirra 念；kind 弹窗样式，ck 交给 Cirra 的类型。name 为念出来的品种名 */
function alText(h, { sym, name, T, px, dp = 2 }) {
  const f = v => v.toFixed(dp);
  if (h.type == 'lv') {
    const l = h.l,
      side = l.p < px ? '支撑' : '阻力';
    return {
      text: `${sym} ${T} 价格 ${f(px)} 到达${side} ${f(l.p)}（${l.tfs.join('·')}${l.touch >= 3 ? ` · 挡回${l.touch}次` : ''}）`,
      say: `${name} 到了${side} ${f(l.p)} 附近`,
      kind: 'lv',
      ck: 'lv',
    };
  }
  const g = h.g,
    dn = g.kind + (g.dir > 0 ? '做多' : '做空');
  if (h.type == 'sc')
    return {
      text: `${sym} ${T} 情景触发：${dn}，入场 ${f(g.entry)} / 止损 ${f(g.stop)} / 目标 ${f(g.tgt)}（1:${g.rr.toFixed(1)}）`,
      say: `${name} ${TFN[T]}出现${dn}，入场 ${f(g.entry)}，止损 ${f(g.stop)}`,
      kind: 'sc',
      ck: 'sc',
    };
  return {
    text: `${sym} ${T} 情景${g.state}：${dn}（入场 ${f(g.entry)}）`,
    say: `${name} ${TFN[T]}那个${dn}${g.state.replace(/（.*?）/g, '')}了`,
    kind: 'sc',
    ck: 'scx',
  };
}
/* 入场条件凑齐（页面 alerts.js 和代理 server/entrywatch.js 共用）。满没满足只看 entryCheck（core/summary.js）的结果，这里不另设门槛，
   只管“同一次触发只说一次”。es：{ 周期: entryCheck 的返回值 }；st：{ 周期: 说过的触发 }（原地更新）。
   某个周期第一次见到时只记下、不提醒；之后每出现一次新的触发K线、三项又都满足，返回一条 { T, e }。
   价格来回晃、三项掉了又凑齐，只要还是同一根触发K线就不再说 */
function entryAlerts(es, st) {
  const out = [];
  for (const T of Object.keys(es)) {
    const e = es[T];
    if (!e) continue;
    const g = e.n == 3 ? e.steps.candle.trig : null,
      k = g && entryKey(g);
    if (!st[T]) st[T] = k ? [k] : [];
    else if (k && !st[T].includes(k)) {
      st[T] = [...st[T], k].slice(-20);
      out.push({ T, e });
    }
  }
  return out;
}
const entryKey = g => g.dir + '|' + g.ts;
/* 那一条的文字：只说条件凑齐了，不说可以买、可以卖 */
function entryText({ T, e }, { sym, name, dp = 2 }) {
  const f = v => v.toFixed(dp),
    { place, candle } = e.steps,
    g = candle.trig,
    p = e.plan,
    side = e.want > 0 ? '做多' : '做空',
    lw = e.want > 0 ? '支撑' : '阻力',
    big = e.want > 0 ? '偏多' : '偏空';
  return {
    text: `${sym} ${TFN[T]} ${side}的三项条件都满足了：大周期${big}，回到${lw} ${f(place.lv.price)}，${g.ago ? g.ago + ' 根前' : '刚'}收出${g.shape}。规则算的入场参考 ${f(p.entry)} / 止损 ${f(p.stop)} / 目标 ${f(p.tgt)}（1:${p.rr.toFixed(1)}）。只是条件凑齐，不是买卖建议`,
    say: `${name} ${TFN[T]}上，${side}的三项条件都满足了：大周期${big}，在${lw} ${f(place.lv.price)} 附近收出${g.shape}。只是条件凑齐，回测没发现可靠优势，你自己再看看`,
    kind: 'en',
    ck: 'en',
  };
}
