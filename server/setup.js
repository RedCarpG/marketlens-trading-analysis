'use strict';
/* 代理（index.js）和单次命令（ask.js）共用的一份：读 .env、定各样东西存在哪、搭出两个看守。
   放在一处，免得两边的开关文件、品种、密钥各写各的对不上。引用它不联网、不监听端口、不写文件。 */
const fs = require('fs');
const path = require('path');
const { TFS, createClient, createTrader, Upstream } = require('./etoro');
const { createStore } = require('./store');
const { createYahoo } = require('./yahoo');
const { createEvents, parseFeeds } = require('./events');
const { parseWatch } = require('./watch');
const { createJournal } = require('./journal');
const { createPosWatch, parsePos } = require('./poswatch');
const { createEntryWatch } = require('./entrywatch');

const ROOT = path.resolve(__dirname, '..');
function loadEnv(f) {
  if (!fs.existsSync(f)) return;
  for (const ln of fs.readFileSync(f, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = ln.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*?)\s*$/);
    if (!m) continue;
    let v = m[2];
    if (/^(['"]).*\1$/.test(v)) v = v.slice(1, -1);
    if (!(m[1] in process.env)) process.env[m[1]] = v;
  }
}
loadEnv(path.join(ROOT, '.env'));

const E = process.env, HOST = E.HOST || '127.0.0.1', PORT = +E.PORT || 8787;
const KEYS = !!(E.ETORO_API_KEY && E.ETORO_USER_KEY), PRICE = (E.ETORO_PRICE || 'bid').toLowerCase();
/* 交易记录用单独的只读密钥，与行情密钥分开 */
const TKEYS = !!(E.ETORO_TRADE_API_KEY && E.ETORO_TRADE_USER_KEY);
const BASE = E.ETORO_BASE_URL || 'https://public-api.etoro.com';
/* ETORO_SYMBOL_MAP=GOLD=18,XAUUSD=18：跳过搜索，直接指定 instrumentId */
const symbolMap = Object.fromEntries((E.ETORO_SYMBOL_MAP || '').split(',').map(s => s.split('=').map(x => x.trim())).filter(([k, v]) => k && /^\d+$/.test(v)).map(([k, v]) => [k, +v]));

/* 数据服务。reuse：本地存着的大周期K线还没走完就不重取（见 etoro.js），给跑一次就退的命令用 */
function createParts({ reuse = false } = {}) {
  /* 本地K线存储放在 var/candles（不入 Git）；ETORO_STORE_DIR 可改位置 */
  const store = createStore(E.ETORO_STORE_DIR || path.join(ROOT, 'var', 'candles'));
  return {
    store,
    client: createClient({ apiKey: E.ETORO_API_KEY, userKey: E.ETORO_USER_KEY, baseUrl: BASE, symbolMap, store, reuse }),
    trader: createTrader({ apiKey: E.ETORO_TRADE_API_KEY, userKey: E.ETORO_TRADE_USER_KEY, baseUrl: BASE }),
    yahoo: createYahoo(),
    /* 经济日历与新闻：公开来源，不需要密钥；拉到的日历存在 var/events（EVENTS_DIR 可改位置） */
    events: createEvents({ dir: E.EVENTS_DIR || path.join(ROOT, 'var', 'events'), ua: E.EVENTS_UA || undefined, blsKey: E.BLS_API_KEY || '', feeds: parseFeeds(E.NEWS_FEEDS) }),
    /* 交易日记与我的守则：只存在本机 var/journal.json（JOURNAL_FILE 可改位置），见 journal.js */
    journal: createJournal(E.JOURNAL_FILE || path.join(ROOT, 'var', 'journal.json')),
  };
}
const createUpstream = opt => new Upstream(E.ETORO_WS_URL || 'wss://ws.etoro.com/ws', { apiKey: E.ETORO_API_KEY, userKey: E.ETORO_USER_KEY }, opt);

/* 持仓看守：看我的止损 / 止盈、新开仓时对照守则（见 poswatch.js）。
   说不说是它自己的两个开关，在页面预警页勾（POST /api/cirra/prefs），默认都不说；CIRRA_POS=off 整个不看。
   cirra：把话交给谁（{ status, send }） */
const makePosWatch = ({ client, trader, events, journal }, cirra, opt = {}) =>
  createPosWatch({
    list: parsePos(E.CIRRA_POS, { keys: KEYS, tkeys: TKEYS }),
    positions: () => trader.open(),
    closed: () => trader.closed(364),
    resolve: s => client.resolve(s),
    candles: (s, tf, n) => client.candles(s, tf, n),
    calendar: () => events.calendar(),
    rules: () => journal.get().rules,
    cirra,
    file: E.CIRRA_POS_FILE || path.join(ROOT, 'var', 'poswatch.json'),
    ...opt,
  });
/* 入场条件看守：看条件单的三项凑齐没有（见 entrywatch.js）。开关同样在预警页“页面关着也说”里，默认不说 */
const makeEntryWatch = ({ client, yahoo }, cirra, opt = {}) =>
  createEntryWatch({
    list: parseWatch('gold', { keys: KEYS, tfs: TFS }),
    candles: (src, s, tf, n) => (src === 'etoro' ? client : yahoo).candles(s, tf, n),
    cirra,
    file: E.CIRRA_ENTRY_FILE || path.join(ROOT, 'var', 'entrywatch.json'),
    ...opt,
  });

module.exports = { ROOT, E, HOST, PORT, KEYS, TKEYS, PRICE, createParts, createUpstream, makePosWatch, makeEntryWatch };
