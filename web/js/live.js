/* 实时连接：断了自己重连；断线期间收掉的K线要补回来（用在 data.js 的 subscribe 和 app.js 的 start） */
/* 连上 url，收到的每条交给 onMsg，连接状态变了交给 onState（1 连上，0 断了、正在重连）。返回关闭函数，主动关的不再连。
   断开后等 1、2、4 … 最长 30 秒再连，收到过消息就从 1 秒重新算（只是连上不算：代理连上后也可能马上因为上游出错关掉）；
   1008 是代理明确拒绝（没密钥、参数不对），再连也一样，不重连。
   stall：这么久没有消息就当成已经断了（电脑睡过、换了网络后连接可能不报错）；只给一直有报价的来源用，休市会没有报价的不要给 */
function keepWS(url, onMsg, onState = () => {}, { stall = 0, WS = WebSocket } = {}) {
  let w,
    tm,
    wd,
    n = 0,
    off = 0;
  const drop = s => {
      if (s !== w || off) return;
      w = null;
      clearTimeout(wd);
      onState(0);
      tm = setTimeout(open, Math.min(30e3, 1e3 * 2 ** n++));
    },
    watch = s => {
      if (!stall) return;
      clearTimeout(wd);
      wd = setTimeout(() => {
        drop(s);
        s.close();
      }, stall);
    };
  function open() {
    clearTimeout(tm);
    const s = (w = new WS(url));
    watch(s);
    s.onopen = () => s === w && onState(1);
    s.onmessage = e => {
      if (s !== w) return;
      n = 0;
      watch(s);
      onMsg(e);
    };
    s.onclose = e => {
      if (e && e.code == 1008) {
        if (s === w) clearTimeout(wd);
        return;
      }
      drop(s);
    };
  }
  open();
  return () => {
    off = 1;
    clearTimeout(tm);
    clearTimeout(wd);
    const s = w;
    w = null;
    if (s) s.close();
  };
}
/* 推送来了新的一根 ts，手里最后一根是 last：中间隔了整根，或者上一条消息已经是一分钟以前（gone 毫秒，刚连上给 Infinity），
   说明没有看着 last 走完，它的收盘价不可信、中间也可能缺几根，要重取一遍。周末开盘也会算进来，多取一次而已 */
const missedBars = (tf, last, ts, gone) => ts > last && (ts > nxt(tf, last) || gone > 60e3);
/* 重取的历史和手里的接起来。历史还没有到 to 这一根（代理有缓存）时返回 null：上一根的数可能还是收盘前的，过一会儿再取 */
function joinBars(hist, own, to) {
  if (!hist || !hist.length) return null;
  const a = hist[0].timestamp,
    z = hist[hist.length - 1].timestamp;
  return z < to
    ? null
    : [
        ...own.filter(b => b.timestamp < a),
        ...hist.slice(0, -1),
        ...(own.some(b => b.timestamp == z) ? [] : hist.slice(-1)),
        ...own.filter(b => b.timestamp >= z),
      ];
}
