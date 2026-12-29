/* 页面通用：DOM 简写、自选列表、本机偏好存储 */
const $ = s => document.querySelector(s);
/* 是否经本地代理打开：eToro 行情、交易记录和K线存储都要通过本机代理（127.0.0.1），在其他地方（如 GitHub Pages、直接打开文件）不可用 */
const LOCAL = /^(127\.0\.0\.1|localhost|\[::1\])$/.test(location.hostname) && location.protocol.startsWith('http');
/* grp：左侧分组；新增品种时指定分组，GRPS 决定分组顺序。
   srcs：可切换的数据服务 → 该服务里的代码（src 为默认，设置里可改，按品种记在本地；服务说明见 data.js 的 SRCN）
   ccy：经济日历里与它相关的货币（默认 USD）；news：新闻主题 gold / btc（不写为宏观），见 events.js；
   rel：分析页“相关品种”那一块看哪几样（related.js）——k 是 Yahoo 的代码，p 小数位，unit: 'bp' 表示变化按基点写（收益率）；
   cot：分析页“期货持仓”那一块用哪个合约的 CFTC 报告——code 是 CFTC 的 6 位合约代码（COMEX 黄金期货 088691），name 是念出来的名字 */
const REL_DXY = { k: 'DX-Y.NYB', name: '美元指数', p: 2 },
  REL_US10 = { k: '^TNX', name: '美国 10 年期收益率', p: 2, unit: 'bp' };
const WL = [
  {
    sym: 'GOLD',
    name: '黄金 GOLD',
    src: 'etoro',
    srcs: { etoro: 'GOLD', yahoo: 'GC=F', history: 'gc' },
    p: 2,
    grp: '黄金',
    news: 'gold',
    rel: [REL_DXY, REL_US10, { k: 'SI=F', name: '白银期货', p: 2 }],
    cot: { code: '088691', name: '黄金期货' },
  },
  {
    sym: 'BTCUSDT',
    name: '比特币 BTC',
    src: 'binance',
    srcs: { binance: 'BTCUSDT', history: 'btc' },
    p: 2,
    grp: '加密货币',
    news: 'btc',
    rel: [REL_DXY, REL_US10, { k: 'GC=F', name: '黄金期货', p: 2 }],
  },
  { sym: 'GC', name: '黄金期货 GC', src: 'demo', p: 2, base: 2650, grp: '模拟', news: 'gold' },
  { sym: 'AAPL', name: '苹果 AAPL', src: 'demo', p: 2, base: 230, grp: '模拟' },
  { sym: 'EURUSD', name: '欧元/美元', src: 'demo', p: 5, base: 1.08, grp: '模拟', ccy: ['EUR', 'USD'] },
];
const GRPS = ['黄金', '美股', '外汇', '加密货币', '模拟', '本地'];
/* 本机偏好（主题、配色、分组折叠、上次品种）；存储不可用时用默认值 */
/* 项目原名 FinBot：首次以新名字运行时，把旧的 finbot.* 偏好复制到 marketlens.* */
try {
  const ks = Object.keys(localStorage);
  if (!ks.some(k => k.startsWith('marketlens.')))
    ks.filter(k => k.startsWith('finbot.')).forEach(k =>
      localStorage.setItem('marketlens.' + k.slice(7), localStorage.getItem(k))
    );
} catch (_) {}
const LS = {
  get(k, d) {
    try {
      const v = localStorage.getItem('marketlens.' + k);
      return v == null ? d : JSON.parse(v);
    } catch (_) {
      return d;
    }
  },
  set(k, v) {
    try {
      localStorage.setItem('marketlens.' + k, JSON.stringify(v));
    } catch (_) {}
  },
};
/* 第一眼减负（2026-11-29，SPEC 3.3.20）改了几样默认值。浏览器里存过的旧选择只在升级时处理一次（uiv 记着处理到哪一版）：
   - 图上标注（marks）：存下来的是当时全部开关的样子，分不出哪些是自己点的。“前高前低”以外的照旧；
     “前高前低”回到新的默认（关），新加的三项（其余的价位、已平仓的交易、信号的字）没存过，自然是默认（关）；
   - 分析页各块的开合（blk）：以前块一画出来就会被记成“开着”，所以存着的多半不是自己点的，分析页的几块回到新的默认，
     别的页（交易、事件、预警）的不动；
   - 自选开合（wlCol）、面板开合、主题、配色都不动。之后再点的照常记住
   2026-12-26（第 3 版）排版改成“图优先”：右侧面板默认收成一列图标，“位置”摘要挪到底部一行。存过“面板展开”的浏览器回到新的默认（收起）一次，
   之后自己点开的照常记住
   2026-12-29（第 4 版）分析页最上面加了“条件单”（现在适不适合入场），面板默认展开在分析页：存过“收起”的浏览器展开一次、回到分析页，
   之后自己收起的照常记住 */
const UIV = 4;
{
  const v = LS.get('uiv', 1);
  if (v < 2) {
    const mk = LS.get('marks', null),
      bk = LS.get('blk', null);
    if (mk) {
      delete mk.hl;
      LS.set('marks', mk);
    }
    if (bk) {
      ['why', 'sc', 'lv', 'sg', 'kv', 'rel', 'cot', 'ss', 'ai'].forEach(k => delete bk[k]);
      LS.set('blk', bk);
    }
  }
  if (v < 4) {
    LS.set('pnCol', 0);
    LS.set('pnTab', 'an');
  }
  if (v < UIV) LS.set('uiv', UIV);
}
