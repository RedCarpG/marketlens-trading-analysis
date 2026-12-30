// 查一次就退的命令（server/ask.js）和 /ping：真的起子进程，对着本机假的 eToro 跑；不联网
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const { spawn } = require('child_process');
const { WebSocketServer } = require('../server/node_modules/ws');
const { createClient } = require('../server/etoro');
const { createStore } = require('../server/store');

const SERVER = path.join(__dirname, '..', 'server'),
  H = 36e5;
const listen = s => new Promise(ok => s.listen(0, '127.0.0.1', () => ok(s.address().port)));
const STEP = { OneHour: H, FourHours: 4 * H, OneDay: 24 * H, OneWeek: 168 * H, FifteenMinutes: H / 4 };

/* 假的 eToro：GOLD = 18；K线在 100~110 之间来回，最后一根还没收盘；持仓放在 box.open */
async function fake() {
  const box = { open: [], calls: [], auth: true, quote: true, fail: null, hang: null };
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://x'),
      iv = (u.pathname.match(/desc\/(\w+)\//) || [])[1],
      name = iv || (u.pathname.includes('/pnl') ? 'open' : u.pathname.includes('/history') ? 'closed' : 'id');
    box.calls.push(name);
    if (box.hang === name) return;
    const send = (code, b) => (res.writeHead(code, { 'content-type': 'application/json' }), res.end(JSON.stringify(b)));
    if (box.fail === name) return send(500, {});
    if (name == 'id')
      return send(200, { results: u.searchParams.get('symbols') == 'GOLD' ? [{ symbol: 'GOLD', instrumentId: 18 }] : [] });
    if (name == 'open') return send(200, { clientPortfolio: { positions: box.open } });
    if (name == 'closed') return send(200, []);
    const st = STEP[iv],
      last = Math.floor(Date.now() / st) * st,
      candles = Array.from({ length: 300 }, (_, i) => {
        const c = 105 + 5 * Math.sin(i / 6);
        return { fromDate: new Date(last - (299 - i) * st).toISOString(), open: c, high: c + 0.5, low: c - 0.5, close: c };
      });
    send(200, { candles: [{ candles }] });
  });
  const wss = new WebSocketServer({ server: srv });
  wss.on('connection', ws =>
    ws.on('message', d => {
      const m = JSON.parse(d);
      if (m.operation == 'Authenticate')
        ws.send(JSON.stringify({ operation: 'Authenticate', success: box.auth, errorMessage: box.auth ? '' : 'bad key' }));
      if (m.operation == 'Subscribe' && box.quote)
        ws.send(
          JSON.stringify({
            messages: [{ topic: 'instrument:18', content: JSON.stringify({ Bid: 2650.5, Ask: 2651, Date: '2026-12-30T10:00:00.000' }) }],
          })
        );
    })
  );
  const port = await listen(srv),
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ask-')),
    spare = http.createServer(),
    free = await listen(spare);
  await new Promise(ok => spare.close(ok));
  const env = {
    ...process.env,
    ETORO_API_KEY: 'SECRET-A',
    ETORO_USER_KEY: 'SECRET-B',
    ETORO_TRADE_API_KEY: 'SECRET-C',
    ETORO_TRADE_USER_KEY: 'SECRET-D',
    ETORO_BASE_URL: `http://127.0.0.1:${port}`,
    ETORO_WS_URL: `ws://127.0.0.1:${port}`,
    ETORO_PRICE: 'bid',
    ETORO_SYMBOL_MAP: '',
    ETORO_STORE_DIR: path.join(dir, 'candles'),
    EVENTS_DIR: path.join(dir, 'events'),
    JOURNAL_FILE: path.join(dir, 'journal.json'),
    CIRRA_POS: '',
    CIRRA_WATCH: '',
    CIRRA_POS_FILE: path.join(dir, 'pos.json'),
    CIRRA_ENTRY_FILE: path.join(dir, 'entry.json'),
    CIRRA_ENDPOINT_FILE: path.join(dir, 'none.json'),
    HOST: '127.0.0.1',
    PORT: String(free),
  };
  const ask = (args, more = {}) =>
    new Promise(ok => {
      const p = spawn(process.execPath, [path.join(SERVER, 'ask.js'), ...args], { env: { ...env, ...more }, cwd: os.tmpdir() });
      let out = '',
        err = '';
      p.stdout.on('data', d => (out += d));
      p.stderr.on('data', d => (err += d));
      p.on('close', code => {
        assert.doesNotMatch(out + err, /SECRET/);
        ok({ code, out, err, json: code ? null : JSON.parse(out) });
      });
    });
  const close = () => (wss.clients.forEach(c => c.terminate()), srv.closeAllConnections(), srv.close(), fs.rmSync(dir, { recursive: true, force: true }));
  return { box, dir, env, ask, close };
}
const pos = (id, o = {}) => ({
  positionID: id,
  instrumentID: 18,
  isBuy: true,
  openDateTime: new Date(Date.now() - 5 * H).toISOString(),
  openRate: 105,
  units: 3,
  amount: 98765,
  stopLossRate: 100,
  unrealizedPnL: { pnL: -4321, closeRate: 105 },
  ...o,
});
const near = pos(7, { unrealizedPnL: { pnL: -4321, closeRate: 100.05 } });
const read = f => JSON.parse(fs.readFileSync(f, 'utf8'));

test('ask quote：回一笔报价；代码不对、没密钥、鉴权失败、用法不对时标准输出是空的、退出码不是 0', async () => {
  const f = await fake();
  try {
    const [ok, bad, nokey, usage, sym] = await Promise.all([
      f.ask(['quote', 'GOLD', '--json']),
      f.ask(['quote', 'NOPE', '--json']),
      f.ask(['quote', 'GOLD', '--json'], { ETORO_API_KEY: '' }),
      f.ask([]),
      f.ask(['quote', 'a b', '--json']),
    ]);
    /* 没带时区的时间按 UTC 算 */
    assert.deepEqual(ok.json, { schema: 1, symbol: 'GOLD', price: 2650.5, time: Date.UTC(2026, 11, 30, 10) });
    assert.equal(ok.err, '');
    for (const [r, code, why] of [
      [bad, 1, /未找到品种 NOPE/],
      [nokey, 1, /没有配置/],
      [usage, 2, /用法/],
      [sym, 2, /用法/],
    ]) {
      assert.deepEqual([r.code, r.out], [code, '']);
      assert.match(r.err, why);
    }
    f.box.auth = false;
    const no = await f.ask(['quote', 'GOLD', '--json']);
    assert.deepEqual([no.code, no.out], [1, '']);
    assert.match(no.err, /Authenticate 失败/);
    assert.deepEqual(fs.readdirSync(f.dir), []); // 不写文件
  } finally {
    f.close();
  }
});

test('ask watch：开关都关着不取数；开了以后先建基准，走近止损说一次，不重复，话里没有金额；ATR 不每次重取', async () => {
  const f = await fake();
  try {
    assert.deepEqual((await f.ask(['watch', '--json'])).json, { schema: 1, say: [] });
    assert.deepEqual(f.box.calls, []);
    fs.writeFileSync(f.env.CIRRA_POS_FILE, JSON.stringify({ prefs: { sl: 1, ck: 0 } }));
    f.box.open = [pos(7)];
    assert.deepEqual((await f.ask(['watch', '--json'])).json.say, []);
    assert.equal(f.box.calls.filter(c => c == 'OneHour').length, 1);
    f.box.open = [near];
    /* 隔了 20 分钟才跑下一次也接得上（代理自己是 5 分钟） */
    fs.writeFileSync(f.env.CIRRA_POS_FILE, JSON.stringify({ ...read(f.env.CIRRA_POS_FILE), at: Date.now() - 20 * 60e3 }));
    const r = await f.ask(['watch', '--json']);
    assert.equal(r.json.say.length, 1);
    assert.equal(r.json.say[0].kind, 'dn');
    assert.match(r.json.say[0].text, /^黄金 GOLD 离你的止损 100\.00 只差/);
    assert.match(r.out, /^[\x20-\x7e]+\n$/); // 只有 ASCII
    assert.doesNotMatch(r.json.say[0].text, /98765|4321|\$/);
    assert.deepEqual((await f.ask(['watch', '--json'])).json.say, []);
    assert.equal(f.box.calls.filter(c => c == 'OneHour').length, 1);
    /* 取不到持仓又没话说：算出错 */
    f.box.fail = 'open';
    const e = await f.ask(['watch', '--json']);
    assert.deepEqual([e.code, e.out], [1, '']);
    assert.match(e.err, /持仓：eToro 返回 500/);
  } finally {
    f.close();
  }
});

test('ask watch：入场条件也看，用它自己的开关；大周期K线没走完不重取；一个出错不连累另一个', async () => {
  const f = await fake();
  try {
    fs.writeFileSync(f.env.CIRRA_ENTRY_FILE, JSON.stringify({ prefs: { en: 1 }, seen: {} }));
    assert.deepEqual((await f.ask(['watch', '--json'])).json.say, []);
    assert.ok(read(f.env.CIRRA_ENTRY_FILE).seen['etoro|GOLD']);
    assert.ok(!f.box.calls.includes('open')); // 持仓的开关没开，不读持仓
    const n = () => ['OneHour', 'FourHours', 'OneDay', 'OneWeek'].map(k => f.box.calls.filter(c => c == k).length);
    assert.deepEqual(n(), [1, 1, 1, 1]);
    await f.ask(['watch', '--json']);
    assert.deepEqual(n(), [2, 1, 1, 1]);
    /* 入场条件取不到K线，持仓那句照样回 */
    fs.writeFileSync(
      f.env.CIRRA_POS_FILE,
      JSON.stringify({ prefs: { sl: 1 }, seen: { GOLD: ['7'] }, arm: { GOLD: { 'sl|7|止损': true } }, atr: { GOLD: { x: 1, px: 105, until: Date.now() + H } }, at: Date.now() })
    );
    f.box.open = [near];
    f.box.fail = 'OneHour';
    const r = await f.ask(['watch', '--json']);
    assert.deepEqual([r.code, r.json.say.map(s => s.kind)], [0, ['dn']]);
    assert.match(r.err, /入场条件：eToro 返回 500/);
  } finally {
    f.close();
  }
});

test('软件开着时：/ping 报身份和版本；watch 回空的、不动状态；别的网站问不到 /ping', async () => {
  const f = await fake();
  fs.writeFileSync(f.env.CIRRA_POS_FILE, JSON.stringify({ prefs: { sl: 1 } }));
  f.box.open = [near];
  const p = spawn(process.execPath, [path.join(SERVER, 'index.js')], { env: f.env });
  try {
    await new Promise((ok, no) => (p.stdout.on('data', d => /已启动/.test(d) && ok()), p.on('close', () => no(new Error('没起来')))));
    const at = `http://127.0.0.1:${f.env.PORT}/ping`;
    assert.deepEqual(await (await fetch(at)).json(), {
      app: 'marketlens',
      version: require('../package.json').version,
      api: 1,
      busy: false,
      core: require('../core/package.json').version,
    });
    assert.equal((await fetch(at, { headers: { origin: 'http://evil.example' } })).status, 403);
    const before = fs.readFileSync(f.env.CIRRA_POS_FILE, 'utf8');
    assert.deepEqual((await f.ask(['watch', '--json'])).json, { schema: 1, say: [] });
    assert.equal(fs.readFileSync(f.env.CIRRA_POS_FILE, 'utf8'), before);
    assert.deepEqual(f.box.calls, []);
  } finally {
    p.kill();
    f.close();
  }
});

test('createClient reuse：存着的 4 小时没走完就直接用，走完了重取；1 小时每次都取；默认不变', async () => {
  const f = await fake();
  try {
    const mk = reuse => createClient({ apiKey: 'a', userKey: 'b', baseUrl: f.env.ETORO_BASE_URL, symbolMap: { GOLD: 18 }, store: createStore(f.env.ETORO_STORE_DIR), reuse });
    const got = async (reuse, tf) => {
      const n = f.box.calls.length,
        b = await mk(reuse).candles('GOLD', tf, 500);
      assert.equal(b.length, 300);
      return f.box.calls.length - n;
    };
    assert.deepEqual([await got(true, '4h'), await got(true, '4h'), await got(false, '4h')], [1, 0, 1]);
    assert.deepEqual([await got(true, '1h'), await got(true, '1h')], [1, 1]);
    const s = createStore(f.env.ETORO_STORE_DIR),
      file = path.join(f.env.ETORO_STORE_DIR, '18', '4h.json'),
      j = read(file);
    assert.equal(s.load(18, '4h').length, 300);
    j.bars.pop(); // 最后存着的一根已经走完了
    fs.writeFileSync(file, JSON.stringify(j));
    assert.equal(await got(true, '4h'), 1);
  } finally {
    f.close();
  }
});
