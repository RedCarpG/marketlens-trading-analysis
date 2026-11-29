'use strict';
/* MarketLens 本地代理：只监听本机，托管 web/ 下的页面，并提供可切换的数据服务（src）：
   etoro   eToro 行情（需密钥，实时报价；K线存到本地，历史随使用增长）
   yahoo   Yahoo Finance（无需密钥，非官方接口；期货约延迟 10 分钟，实时按 15 秒轮询最新价）
   history tools/import-history.js 导入的长周期历史（var/history/<名称>/，只有 1d/1w/1M，不更新）
   GET /api/sources                                     → 各数据服务是否可用、已导入的历史数据集
   GET /api/candles?src=&symbol=&interval=&count=       → 标准化K线数组（旧到新）
   WS  /api/stream?src=&symbol=&interval=               → 推送标准化单根K线（附报价时间 qt）
   旧路径 /api/etoro/candles、/api/etoro/stream 等同 src=etoro。
   GET /api/fx?ccy=EUR|CNY                              → 汇率：1 美元 = ? 目标货币的日线与当前值（交易页金额换算用）
   GET /api/events/calendar                             → 经济日历（Forex Factory + BLS / 美联储官方日程）与 BLS 最新官方数据
   GET /api/events/news?topic=&lang=                    → 新闻（RSS，按主题和语言）
   GET /api/newslog/days?topic=  /  GET /api/newslog?topic=&from=&to=   → 每天存下的新闻标题：哪几天有、某几天的标题（见 newslog.js）
   GET /api/cftc?code=                                  → CFTC 每周持仓报告里管理基金的多、空和总未平仓（见 cftc.js）
   GET /api/cirra/status                                → 桌宠 Cirra 开没开（见 cirra.js）
   POST /api/cirra/notify  { text, kind }               → 让 Cirra 把一条预警说出来
   POST /api/cirra/prefs   { sl, ck }                   → 持仓看守说不说止损 / 止盈、开仓体检（它自己的两个开关，见 poswatch.js）
   GET  /api/ai/log?sym=&tf=                            → AI 分析的记录（页面按之后的K线打分）
   POST /api/ai/analyze    { prompt, meta }                   → 请 Cirra 的 AI 分析一次（提问 + 分析包），回整段回答（只有这两个地址收 POST）
   密钥只从项目根目录 .env 读取，不发给前端、不写日志。 */
const http = require('http'), fs = require('fs'), path = require('path');
const { WebSocketServer } = require('ws');
const { TFS, createClient, createTrader, advance, pickPrice, Upstream } = require('./etoro');
const { createStore } = require('./store');
const { createYahoo } = require('./yahoo');
const { createEvents, parseFeeds, TOPIC, LANGS } = require('./events');
const crypto = require('crypto');
const { createCirra, KIND } = require('./cirra');
const { createWatch, parseWatch } = require('./watch');
const { createAiLog, parseBias, cleanMeta } = require('./ailog');
const { createJournal } = require('./journal');
const { createPosWatch, parsePos } = require('./poswatch');
const { createCftc, CODE: CFTC_CODE } = require('./cftc');
const { createNewsLog, DAY_RE } = require('./newslog');

const ROOT = path.resolve(__dirname, '..');
function loadEnv(f) {
  if (!fs.existsSync(f)) return;
  for (const ln of fs.readFileSync(f, 'utf8').replace(/^﻿/, '').split(/\r?\n/)) {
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
/* ETORO_SYMBOL_MAP=GOLD=18,XAUUSD=18：跳过搜索，直接指定 instrumentId */
const symbolMap = Object.fromEntries((E.ETORO_SYMBOL_MAP || '').split(',').map(s => s.split('=').map(x => x.trim())).filter(([k, v]) => k && /^\d+$/.test(v)).map(([k, v]) => [k, +v]));
/* 本地K线存储放在 var/candles（不入 Git）；ETORO_STORE_DIR 可改位置 */
const store = createStore(E.ETORO_STORE_DIR || path.join(ROOT, 'var', 'candles'));
const client = createClient({ apiKey: E.ETORO_API_KEY, userKey: E.ETORO_USER_KEY, baseUrl: E.ETORO_BASE_URL || 'https://public-api.etoro.com', symbolMap, store });
const upstream = new Upstream(E.ETORO_WS_URL || 'wss://ws.etoro.com/ws', { apiKey: E.ETORO_API_KEY, userKey: E.ETORO_USER_KEY });
const yahoo = createYahoo();
/* 导入的长周期历史：每次请求重新读文件（导入工具可能在代理运行时更新数据） */
const HIST = path.join(ROOT, 'var', 'history');
function readHist(name, tf) {
  try { return JSON.parse(fs.readFileSync(path.join(HIST, name, tf + '.json'), 'utf8')).bars.map(([timestamp, open, high, low, close, volume]) => ({ timestamp, open, high, low, close, volume })); }
  catch { return []; }
}
function histSets() {
  let names = [];
  try { names = fs.readdirSync(HIST).filter(n => fs.statSync(path.join(HIST, n)).isDirectory()); } catch { return []; }
  return names.map(name => {
    const tfs = TFS.filter(tf => fs.existsSync(path.join(HIST, name, tf + '.json'))), d = readHist(name, '1d');
    return { name, tfs, count: d.length, from: d.length ? d[0].timestamp : null, to: d.length ? d[d.length - 1].timestamp : null };
  }).filter(s => s.tfs.length);
}
/* 数据服务：sym 为该服务允许的代码格式；need() 返回不可用的原因；candles(symbol, interval, count) 返回标准化K线 */
const SRCS = {
  etoro: { sym: /^[A-Za-z0-9._-]{1,30}$/, need: () => !KEYS && '未配置 ETORO_API_KEY / ETORO_USER_KEY（见 .env.example）', candles: (s, tf, n) => client.candles(s, tf, n) },
  yahoo: { sym: /^[A-Za-z0-9.^=_-]{1,30}$/, need: () => null, candles: (s, tf, n) => yahoo.candles(s, tf, n) },
  history: {
    sym: /^[A-Za-z0-9_-]{1,40}$/,
    need: () => null,
    candles: async (s, tf, n) => {
      const b = readHist(s, tf);
      if (!b.length) { const e = new Error(`本地历史没有 ${s} 的 ${tf}（用 npm run import 导入；只有 1d/1w/1M）`); e.status = 404; throw e; }
      return b.slice(-n);
    },
  },
};

/* 汇率（交易页把美元金额换成欧元 / 人民币）：1 美元 = ? 目标货币，日线（约 3 年）与当前值，缓存 10 分钟；只取不存（不进本地K线存储和后台补拉）。
   优先 eToro 外汇品种（需行情密钥；EURUSD 取倒数，USDCNH 为离岸人民币），取不到或数值不合理时用 Yahoo（EUR=X、CNY=X） */
const FXS = { EUR: { etoro: 'EURUSD', inv: true, yahoo: 'EUR=X', ok: r => r > 0.5 && r < 2 }, CNY: { etoro: 'USDCNH', inv: false, yahoo: 'CNY=X', ok: r => r > 4 && r < 10 } };
const fxCache = new Map();
async function fxRates(ccy) {
  const c = fxCache.get(ccy);
  if (c && Date.now() - c.at < 600e3) return c.p;
  const F = FXS[ccy];
  const p = (async () => {
    if (KEYS) {
      try {
        const bars = await client.peek(F.etoro, '1d'), rates = bars.map(b => [b.timestamp, F.inv ? 1 / b.close : b.close]);
        if (rates.length > 100 && rates.every(([, r]) => F.ok(r))) return { ccy, src: 'eToro ' + F.etoro, rates, now: { rate: rates[rates.length - 1][1], time: Date.now() } };
      } catch (e) { console.warn(`[fx] eToro ${F.etoro}: ${e.message}，改用 Yahoo`); }
    }
    const bars = await yahoo.candles(F.yahoo, '1d', 1100), q = await yahoo.quote(F.yahoo).catch(() => null);
    const rates = bars.map(b => [b.timestamp, b.close]).filter(([, r]) => F.ok(r));
    if (!rates.length) throw new Error('取不到汇率');
    return { ccy, src: 'Yahoo ' + F.yahoo, rates, now: q && F.ok(q.price) ? { rate: q.price, time: q.time } : { rate: rates[rates.length - 1][1], time: rates[rates.length - 1][0] } };
  })();
  fxCache.set(ccy, { at: Date.now(), p });
  p.catch(() => fxCache.delete(ccy));
  return p;
}

/* 交易记录用单独的只读密钥，与行情密钥分开 */
const TKEYS = !!(E.ETORO_TRADE_API_KEY && E.ETORO_TRADE_USER_KEY);
const trader = createTrader({ apiKey: E.ETORO_TRADE_API_KEY, userKey: E.ETORO_TRADE_USER_KEY, baseUrl: E.ETORO_BASE_URL || 'https://public-api.etoro.com' });
/* 经济日历与新闻：公开来源，不需要密钥；拉到的日历存在 var/events（EVENTS_DIR 可改位置） */
const events = createEvents({ dir: E.EVENTS_DIR || path.join(ROOT, 'var', 'events'), ua: E.EVENTS_UA || undefined, blsKey: E.BLS_API_KEY || '', feeds: parseFeeds(E.NEWS_FEEDS) });
/* 新闻标题存档：每次取到新闻顺手存一份，另外每 4 小时自己取一遍各主题（见 newslog.js）；存在 var/news（NEWS_LOG_DIR 可改位置），留两年 */
const newsLog = createNewsLog({ dir: E.NEWS_LOG_DIR || path.join(ROOT, 'var', 'news') });
/* CFTC 每周持仓报告：公开数据，不需要密钥；取来的存在 var/cftc（CFTC_DIR 可改位置），见 cftc.js */
const cftc = createCftc({ dir: E.CFTC_DIR || path.join(ROOT, 'var', 'cftc') });
/* 桌宠 Cirra：读她写的 endpoint 文件，把预警转给她的 /notify */
const cirra = createCirra(E.CIRRA_ENDPOINT_FILE ? { file: E.CIRRA_ENDPOINT_FILE } : {});
/* “让 Cirra 分析”要她有 POST /ask；她的主线没有这个接口，默认收起，CIRRA_ASK=1 才在页面上显示 */
const ASK = /^(1|true|on|yes)$/i.test((E.CIRRA_ASK || '').trim());
/* 常驻预警：页面关着时也看价位和情景，交给 Cirra（见 watch.js） */
const watch = createWatch({
  list: parseWatch(E.CIRRA_WATCH, { keys: KEYS, tfs: TFS }),
  candles: (src, s, tf, n) => SRCS[src].candles(s, tf, n),
  cirra,
  file: E.CIRRA_WATCH_FILE || path.join(ROOT, 'var', 'watch.json'),
  pollMs: Math.max(1, +E.CIRRA_WATCH_POLL_MIN || 5) * 60e3,
});

/* 页面文件：只托管 web/ 目录下的 html/css/js；路径规范化后必须仍在 web/ 内，防止 ../ 穿越读到 .env 等 */
const WEB = path.join(ROOT, 'web');
const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8' };
function serveWeb(u, res) {
  let rel;
  try { rel = u.pathname === '/' ? 'index.html' : decodeURIComponent(u.pathname).replace(/^\/+/, ''); } catch { return false; }
  const f = path.resolve(WEB, rel), type = MIME[path.extname(f)];
  if (!type || !f.startsWith(WEB + path.sep) || !fs.existsSync(f) || !fs.statSync(f).isFile()) return false;
  res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store' });
  fs.createReadStream(f).pipe(res);
  return true;
}
const ORIGINS = new Set([`http://${HOST}:${PORT}`, `http://localhost:${PORT}`, `http://127.0.0.1:${PORT}`]);
/* 只接受以本机地址访问的 API 请求，防止其他网站通过 DNS 重绑定读取行情和交易记录 */
const HOSTS = new Set([...ORIGINS].map(o => o.slice(7)));
const SYM = /^[A-Za-z0-9._-]{1,30}$/;

function json(res, code, body) {
  res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}
/* AI 分析（docs/AI.md）：页面把提问 + 分析包交过来，转给 Cirra 的 /ask（用她聊天的那个模型、你的登录）。
   每天最多 AI_DAILY 次（默认 20，按本机日期；没真正问到模型的不算），同一份提问 15 分钟内直接回上次的结果 */
const AI_DAILY = Math.max(1, parseInt(E.AI_DAILY, 10) || 20), aiCache = new Map();
let aiDay = '', aiUsed = 0;
/* 留痕：成功的分析记到 var/ai/log.jsonl（AI_LOG_DIR 可改位置），页面按之后的K线打分 */
const aiLog = createAiLog(E.AI_LOG_DIR || path.join(ROOT, 'var', 'ai'));
async function aiAnalyze(prompt, meta) {
  const key = crypto.createHash('sha256').update(prompt).digest('hex'), hit = aiCache.get(key), t = Date.now();
  if (hit && t - hit.at < 15 * 60e3) return { ...hit.r, at: hit.at, cached: true };
  const today = new Date(t).toDateString();
  if (aiDay !== today) { aiDay = today; aiUsed = 0; }
  if (aiUsed >= AI_DAILY) return { ok: false, reason: `今天已经分析了 ${AI_DAILY} 次（.env 的 AI_DAILY 可改）` };
  aiUsed++;
  const r = await cirra.ask(prompt);
  /* 没问到模型的（她没开、模块关着、上一份没完、版本太老）不占次数 */
  if (!r.ok && (r.status == null || [400, 401, 403, 404, 429].includes(r.status))) aiUsed--;
  if (r.ok) {
    aiCache.set(key, { at: Date.now(), r });
    if (meta) {
      try { aiLog.append({ id: key.slice(0, 12) + '-' + Date.now().toString(36), at: Date.now(), ...meta, bias: parseBias(r.text), summary: r.summary, writer: r.writer, text: r.text }); }
      catch (e) { console.warn('[ai] 记不下来：' + e.message); }
    }
    if (aiCache.size > 20) aiCache.delete(aiCache.keys().next().value);
  } else console.warn(`[ai] ${r.reason}`);
  return { ...r, at: Date.now(), cached: false };
}
/* 交易日记与我的守则：只存在本机 var/journal.json（JOURNAL_FILE 可改位置），见 journal.js */
const journal = createJournal(E.JOURNAL_FILE || path.join(ROOT, 'var', 'journal.json'));
/* 持仓看守：页面关着时也看我的止损 / 止盈、新开仓时对照守则，交给 Cirra（见 poswatch.js）。
   说不说是它自己的两个开关，在页面预警页勾（POST /api/cirra/prefs），默认都不说；CIRRA_POS=off 整个不看 */
const posw = createPosWatch({
  list: parsePos(E.CIRRA_POS, { keys: KEYS, tkeys: TKEYS }),
  positions: () => trader.open(),
  closed: () => trader.closed(364),
  resolve: s => client.resolve(s),
  candles: (s, tf, n) => client.candles(s, tf, n),
  calendar: () => events.calendar(),
  rules: () => journal.get().rules,
  cirra,
  file: E.CIRRA_POS_FILE || path.join(ROOT, 'var', 'poswatch.json'),
});
/* 收 POST 的地址和请求体上限 */
const POSTS = { '/api/cirra/notify': 4096, '/api/cirra/prefs': 256, '/api/ai/analyze': 65536, '/api/journal': 16384 };
/* 读请求体：超过 max 字节返回 null（多出来的读掉丢弃，好正常回 413） */
function readBody(req, max) {
  return new Promise(resolve => {
    const chunks = [];
    let n = 0;
    req.on('data', c => {
      n += c.length;
      if (n <= max) chunks.push(c);
    });
    req.on('end', () => resolve(n > max ? null : Buffer.concat(chunks).toString('utf8')));
    req.on('error', () => resolve(null));
  });
}
function params(u) {
  const src = u.pathname.startsWith('/api/etoro/') ? 'etoro' : u.searchParams.get('src') || '', S = SRCS[src];
  if (!S) return { err: `src 须为 ${Object.keys(SRCS).join('/')}` };
  const symbol = u.searchParams.get('symbol') || '', interval = u.searchParams.get('interval') || '';
  if (!S.sym.test(symbol)) return { err: 'symbol 无效' };
  if (!TFS.includes(interval)) return { err: `interval 须为 ${TFS.join('/')}` };
  /* 有本地存储后历史可以超过 1000 根，单次最多返回 5000 根 */
  return { src, S, symbol, interval, count: Math.min(8000, Math.max(1, parseInt(u.searchParams.get('count'), 10) || 500)) };
}

const server = http.createServer(async (req, res) => {
  const u = new URL(req.url, 'http://local');
  /* 只有 POSTS 里的地址收 POST；其余只读 */
  const isPost = req.method === 'POST' && Object.hasOwn(POSTS, u.pathname);
  if (req.method !== 'GET' && !isPost) return json(res, 405, { error: '只支持 GET' });
  /* 旧地址（拆分前的单文件页面）跳到首页 */
  if (u.pathname === '/market-analyzer.html') { res.writeHead(302, { location: '/' }); return res.end(); }
  if (!u.pathname.startsWith('/api/') && serveWeb(u, res)) return;
  if (u.pathname.startsWith('/api/') && (!HOSTS.has(req.headers.host) || (req.headers.origin && !ORIGINS.has(req.headers.origin)))) return json(res, 403, { error: 'forbidden' });
  if (u.pathname === '/api/health') return json(res, 200, { ok: true, keys: KEYS, trade: TKEYS, price: PRICE, events: true });
  /* 桌宠 Cirra 与 AI 分析。POST 必须带本机页面的 Origin、Content-Type 为 JSON（外站网页发不了：不回 CORS 头，预检过不去）、请求体不超过 POSTS 的上限；
     预警的 kind 只认预设的几种，表情按 kind 定，不收页面传来的表情。她没开时也回 200（ok: false），页面只显示状态。
     watch：常驻预警负责的品种和周期；ask：页面要不要显示“让 Cirra 分析” */
  if (u.pathname === '/api/cirra/status') return json(res, 200, { ...(await cirra.status()), file: cirra.file, watch: watch.list(), pos: posw.status(), ask: ASK });
  if (isPost) {
    if (!req.headers.origin || !ORIGINS.has(req.headers.origin)) return json(res, 403, { error: 'forbidden' });
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) return json(res, 415, { error: '只收 application/json' });
    const raw = await readBody(req, POSTS[u.pathname]);
    if (raw == null) return json(res, 413, { error: '请求体太大' });
    let b;
    try { b = JSON.parse(raw); } catch { return json(res, 400, { error: '不是合法的 JSON' }); }
    if (u.pathname === '/api/ai/analyze') {
      if (!b || typeof b.prompt != 'string' || !b.prompt.trim() || [...b.prompt].length > 40000) return json(res, 400, { error: '须有 prompt（最多 4 万字）' });
      return json(res, 200, await aiAnalyze(b.prompt, cleanMeta(b.meta, TFS)));
    }
    /* 日记与守则：{ rules } 换整份守则，或 { key: "品种|交易号", note } 写一条日记（note 为空是删掉） */
    if (u.pathname === '/api/journal') {
      try {
        if (b && b.rules && typeof b.rules == 'object') return json(res, 200, { ok: true, rules: journal.setRules(b.rules) });
        const note = b ? journal.setNote(b.key, b.note) : undefined;
        if (note === undefined) return json(res, 400, { error: '须有 rules，或 key（品种|交易号）和 note' });
        return json(res, 200, { ok: true, note });
      } catch (e) {
        console.warn(`[journal] ${e.message}`);
        return json(res, 500, { error: e.message });
      }
    }
    /* 持仓看守的两个开关：{ sl, ck }，在页面预警页的“页面关着也说”里勾 */
    if (u.pathname === '/api/cirra/prefs') {
      if (!b || typeof b != 'object' || Array.isArray(b)) return json(res, 400, { error: '须为 { sl, ck }' });
      return json(res, 200, { ok: true, pos: posw.setPrefs({ sl: b.sl, ck: b.ck }) });
    }
    if (!b || typeof b.text != 'string' || !b.text.trim() || !Object.hasOwn(KIND, b.kind)) return json(res, 400, { error: `须有 text，kind 须为 ${Object.keys(KIND).join('/')}` });
    const r = await cirra.send({ text: b.text, emotion: KIND[b.kind], kind: b.kind });
    if (!r.ok && r.reason !== 'Cirra 没开') console.warn(`[cirra] ${r.reason}`);
    return json(res, 200, r);
  }
  if (u.pathname === '/api/journal') return json(res, 200, journal.get());
  /* AI 分析的记录（最近 200 条，可按 sym、tf 筛） */
  if (u.pathname === '/api/ai/log') return json(res, 200, aiLog.list({ sym: u.searchParams.get('sym') || '', tf: u.searchParams.get('tf') || '' }));
  if (u.pathname === '/api/sources') return json(res, 200, { etoro: { ok: KEYS }, yahoo: { ok: true }, history: { ok: true, sets: histSets() } });
  if (u.pathname === '/api/fx') {
    const ccy = u.searchParams.get('ccy') || '';
    if (!FXS[ccy]) return json(res, 400, { error: `ccy 须为 ${Object.keys(FXS).join('/')}` });
    try { return json(res, 200, await fxRates(ccy)); }
    catch (e) { console.warn(`[fx] ${ccy}: ${e.message}`); return json(res, 502, { error: e.message }); }
  }
  /* 经济日历与新闻：主题、语言只接受预设值，代理只访问 events.js 里列出的地址 */
  if (u.pathname === '/api/events/calendar') {
    try { return json(res, 200, await events.calendar()); }
    catch (e) { console.warn(`[events] ${e.message}`); return json(res, 502, { error: e.message }); }
  }
  if (u.pathname === '/api/events/news') {
    const topic = u.searchParams.get('topic') || 'macro', lang = u.searchParams.get('lang') || 'zh';
    if (!TOPIC[topic] || !LANGS[lang]) return json(res, 400, { error: `topic 须为 ${Object.keys(TOPIC).join('/')}，lang 须为 ${Object.keys(LANGS).join('/')}` });
    try { const r = await events.news(topic, lang); newsLog.add(topic, lang, r.items); return json(res, 200, r); }
    catch (e) { console.warn(`[news] ${e.message}`); return json(res, 502, { error: e.message }); }
  }
  /* 存下的新闻标题：/days 列出哪几天有、各几条；不带 /days 的给 from 到 to（含，最多 7 天）的标题 */
  if (u.pathname === '/api/newslog/days' || u.pathname === '/api/newslog') {
    const topic = u.searchParams.get('topic') || '', from = u.searchParams.get('from') || '', to = u.searchParams.get('to') || from;
    if (!TOPIC[topic]) return json(res, 400, { error: `topic 须为 ${Object.keys(TOPIC).join('/')}` });
    if (u.pathname.endsWith('/days')) return json(res, 200, { topic, keepDays: newsLog.keepDays, days: newsLog.days(topic) });
    if (!DAY_RE.test(from) || !DAY_RE.test(to)) return json(res, 400, { error: 'from / to 须为 YYYY-MM-DD' });
    return json(res, 200, { topic, days: newsLog.get(topic, from, to) });
  }
  /* CFTC 每周持仓：?code=6 位合约代码（黄金期货 088691）。取不到又没有存着的回 502；有存着的照回，带 err */
  if (u.pathname === '/api/cftc') {
    const code = u.searchParams.get('code') || '';
    if (!CFTC_CODE.test(code)) return json(res, 400, { error: 'code 须为 6 位数字或大写字母' });
    try { return json(res, 200, await cftc.get(code)); }
    catch (e) { return json(res, 502, { error: e.message }); }
  }
  /* 本地K线存储概况：每个品种/周期的根数与起止时间 */
  if (u.pathname === '/api/store') return json(res, 200, store.list());
  /* 个人交易：已平仓 ?symbol=&days=（1–364，默认 364）与当前持仓 ?symbol=；给了 symbol 时只返回该品种 */
  if (u.pathname === '/api/etoro/trades' || u.pathname === '/api/etoro/positions') {
    if (!TKEYS) return json(res, 503, { error: '未配置 ETORO_TRADE_API_KEY / ETORO_TRADE_USER_KEY（见 .env.example）' });
    const sym = u.searchParams.get('symbol') || '', days = Math.min(364, Math.max(1, parseInt(u.searchParams.get('days'), 10) || 364));
    if (sym && !SYM.test(sym)) return json(res, 400, { error: 'symbol 无效' });
    try {
      const id = sym && KEYS ? await client.resolve(sym) : null, list = u.pathname.endsWith('trades') ? await trader.closed(days) : await trader.open();
      return json(res, 200, id == null ? list : list.filter(t => t.instrumentId === id));
    } catch (e) {
      console.warn(`[${u.pathname.split('/').pop()}] ${e.message}${e.status === 401 || e.status === 403 ? '（检查交易密钥及其读取交易记录的权限）' : ''}`);
      return json(res, e.status === 429 ? 429 : e.status === 401 || e.status === 403 ? 403 : 502, { error: e.message });
    }
  }
  if (u.pathname === '/api/candles' || u.pathname === '/api/etoro/candles') {
    const p = params(u);
    if (p.err) return json(res, 400, { error: p.err });
    const need = p.S.need();
    if (need) return json(res, 503, { error: need });
    try { return json(res, 200, await p.S.candles(p.symbol, p.interval, p.count)); }
    catch (e) {
      if (e.status !== 404) console.warn(`[candles] ${p.src} ${p.symbol} ${p.interval}: ${e.message}${e.detail ? ' ' + e.detail : ''}`);
      return json(res, e.status === 429 ? 429 : e.status === 404 ? 404 : 502, { error: e.message });
    }
  }
  json(res, 404, { error: 'not found' });
});

/* 实时：用 REST 最新一根K线做起点，再用实时报价推进；每个连接最多每 300ms 推送一次。
   推送的K线附带 qt = 最后一笔报价的时间（eToro 报价自带的 Date），页面据此判断是在交易中还是已休市（休市时订阅只收到一笔旧报价）。
   yahoo 没有推送接口：每 15 秒取一次最新价推进当前K线；本地历史不提供实时 */
const WSP = new Set(['/api/stream', '/api/etoro/stream']);
const wss = new WebSocketServer({ server, verifyClient: ({ origin, req }) => WSP.has(new URL(req.url, 'http://local').pathname) && HOSTS.has(req.headers.host) && (!origin || ORIGINS.has(origin)) });
wss.on('connection', async (ws, req) => {
  const p = params(new URL(req.url, 'http://local'));
  if (p.err || p.S.need() || p.src === 'history') return ws.close(1008, p.err || (p.src === 'history' ? 'no live data' : 'no keys'));
  let bar, unsub, timer = null, closed = false, qt = 0;
  ws.on('close', () => { closed = true; clearTimeout(timer); if (unsub) unsub(); });
  if (p.src === 'yahoo') {
    try {
      const seed = await yahoo.candles(p.symbol, p.interval, 1);
      if (closed) return;
      if (!seed.length) return ws.close(1011, 'no candles');
      bar = seed[0];
      const tick = async () => {
        try {
          const q = await yahoo.quote(p.symbol);
          if (closed) return;
          if (q) { bar = advance(bar, p.interval, q.price, q.time); if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ ...bar, qt: q.time })); }
        } catch (e) { console.warn(`[stream] yahoo ${p.symbol}: ${e.message}`); }
        if (!closed) timer = setTimeout(tick, 15e3);
      };
      tick();
    } catch (e) {
      console.warn(`[stream] yahoo ${p.symbol} ${p.interval}: ${e.message}`);
      ws.close(1011, 'upstream error');
    }
    return;
  }
  try {
    const id = await client.resolve(p.symbol), seed = await client.candles(p.symbol, p.interval, 1);
    if (closed) return;
    if (!seed.length) return ws.close(1011, 'no candles');
    bar = seed[0];
    unsub = upstream.add(id, c => {
      const px = pickPrice(c, PRICE), t = Date.parse(c.Date) || Date.now();
      if (px == null) return;
      bar = advance(bar, p.interval, px, t);
      qt = t;
      if (!timer) timer = setTimeout(() => { timer = null; if (ws.readyState === ws.OPEN) ws.send(JSON.stringify({ ...bar, qt })); }, 300);
    });
  } catch (e) {
    console.warn(`[stream] ${p.symbol} ${p.interval}: ${e.message}`);
    ws.close(1011, 'upstream error');
  }
});

/* 端口被占用多半是代理已经在跑（比如开机自启的那个）：说清楚再退出，不打一屏堆栈 */
const onListenError = e => {
  if (e.code !== 'EADDRINUSE') throw e;
  console.error(`端口 ${PORT} 已被占用：MarketLens 代理可能已经在运行（http://${HOST}:${PORT}/）。开机自启的那个用 tools\\autostart.ps1 stop 停掉。`);
  process.exit(1);
};
server.on('error', onListenError);
wss.on('error', onListenError); // ws 把 server 的 error 转发到 wss 上，没人接会直接抛出
server.listen(PORT, HOST, () => {
  console.log(`MarketLens 已启动：http://${HOST}:${PORT}/`);
  if (!KEYS) console.warn('未配置 ETORO_API_KEY / ETORO_USER_KEY：页面可用（模拟、CSV、Binance、Yahoo、本地历史），eToro 数据服务不可用');
  if (!TKEYS) console.warn('未配置 ETORO_TRADE_API_KEY / ETORO_TRADE_USER_KEY：不显示个人交易记录');
  const st = store.list();
  watch.start();
  posw.start();
  newsLog.start({ topics: Object.keys(TOPIC), langs: Object.keys(LANGS), fetchNews: (t, l) => events.news(t, l) });
  const ps = posw.status();
  if (ps.on) console.log(`持仓看守：${ps.symbols.join('、')}（止损 / 止盈${ps.prefs.sl ? '说' : '不说'}，开仓体检${ps.prefs.ck ? '说' : '不说'}；在页面预警页的“页面关着也说”里改）`);
  console.log(`本地K线存储：${st.length ? st.map(s => `${s.instrumentId}/${s.interval} ${s.count}根`).join('，') : '暂无（打开页面后开始积累）'}`);
});

/* 后台补拉：启动 1 分钟后一次，之后每 6 小时一次，把已存过的品种/周期再拉一遍，避免长时间不开页面时短周期断档 */
if (KEYS) {
  const refresh = () => client.refreshStored().then(n => n && console.log(`[store] 已补拉 ${n} 组K线`)).catch(e => console.warn('[store]', e.message));
  setTimeout(refresh, 60e3).unref();
  setInterval(refresh, 6 * 36e5).unref();
}
