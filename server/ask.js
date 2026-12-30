'use strict';
/* 查一次就退的命令：软件没开着时，别的程序也能查价、收提醒。
     node server/ask.js quote <代码> --json   → { schema, symbol, price, time }
     node server/ask.js watch --json          → { schema, say: [{ kind, text }] }
   - 标准输出只有一份 JSON（非 ASCII 字符写成 \uXXXX，不怕 Windows 控制台的编码）；出错时标准输出是空的，
     退出码不是 0（用法不对 2，别的 1），原因写到标准错误。密钥只从 .env 读，不输出。
   - quote：eToro 的一笔实时报价，要行情密钥。price 按 ETORO_PRICE 的口径（默认买价 bid），time 是这笔报价的时间
     （毫秒，UTC）；休市时回的是休市前最后一笔。不写任何文件。
   - watch：把持仓看守（poswatch.js）和入场条件看守（entrywatch.js）各跑一轮，有话要说就写在 say 里，自己不发通知。
     开关、“说过了没有”都沿用它们原来的状态文件；开关都关着时不取数、回空的。软件自己开着时也回空的，由它去说。
     回了就算说过，下次不再回。一次只跑一个，隔 1 到 10 分钟跑一次为宜；隔了超过 GAP，止损 / 止盈重新建立基准、不补说。
     两个看守互不连累：有话要说就照样回，另一个的问题写到标准错误；没话说又有一个出错，才算出错。 */
const S = require('./setup');
const { pickPrice, utc } = require('./etoro');
const { clip } = require('./cirra');

const SCHEMA = 1,
  QUOTE_MS = 15e3,
  WATCH_MS = 40e3,
  GAP = 30 * 60e3;
const SYM = /^[A-Za-z0-9._-]{1,30}$/;
const USAGE = '用法：node server/ask.js quote <代码> --json，或 node server/ask.js watch --json';

const late = (ms, what) => new Promise((_, no) => setTimeout(() => no(new Error(what)), ms));

async function quote(symbol) {
  if (!S.KEYS) throw new Error('没有配置 ETORO_API_KEY / ETORO_USER_KEY（见 .env.example）');
  const { client } = S.createParts(),
    id = await client.resolve(symbol);
  return new Promise((ok, no) => {
    /* 只要一笔：连不上、鉴权失败就直接算失败，不重连 */
    const up = S.createUpstream({ warn: m => no(new Error(m)) });
    up.add(id, c => {
      const price = pickPrice(c, S.PRICE);
      if (price != null) ok({ schema: SCHEMA, symbol, price, time: utc(c.Date) || Date.now() });
    });
  });
}

/* 软件是不是开着：问它自己的端口。连不上是没开；连上了但迟迟不回，当它开着（宁可少说，不说两遍）；回的不是它，就是别的程序占了端口 */
async function running() {
  try {
    const r = await fetch(`http://${S.HOST}:${S.PORT}/api/health`, { signal: AbortSignal.timeout(3e3) }),
      j = await r.json();
    return !!(j && j.ok === true && 'keys' in j && 'trade' in j);
  } catch (e) {
    return e.name === 'TimeoutError';
  }
}

async function watch() {
  if (await running()) return { schema: SCHEMA, say: [] };
  const parts = S.createParts({ reuse: true });
  const jobs = [
    ['持仓', S.makePosWatch, { gapMs: GAP }],
    ['入场条件', S.makeEntryWatch, {}],
  ].map(([name, make, opt]) => {
    const say = [],
      out = { status: async () => ({ running: true }), send: async b => (say.push({ kind: b.kind, text: clip(b.text) }), { ok: true }) };
    return { name, say, w: make(parts, out, opt), err: `${WATCH_MS / 1e3} 秒内没看完`, done: false };
  });
  const run = async j => {
    try {
      await j.w.tick();
      j.err = j.w.status().err;
      j.done = true;
    } catch (e) {
      j.err = e.message;
    }
  };
  /* 到点没看完的那个：它的状态还没存，这次的话不算，下次再说 */
  await Promise.race([Promise.all(jobs.map(run)), late(WATCH_MS, '').catch(() => {})]);
  const say = jobs.filter(j => j.done).flatMap(j => j.say),
    bad = jobs.filter(j => j.err).map(j => `${j.name}：${j.err}`).join('；');
  if (bad && !say.length) throw new Error(bad);
  if (bad) console.error(bad);
  return { schema: SCHEMA, say };
}

async function main(argv) {
  const [cmd, ...rest] = argv.filter(a => a !== '--json');
  if (cmd === 'quote' && rest.length === 1 && SYM.test(rest[0])) return Promise.race([quote(rest[0]), late(QUOTE_MS, `${QUOTE_MS / 1e3} 秒内没收到报价`)]);
  if (cmd === 'watch' && !rest.length) return watch();
  throw Object.assign(new Error(USAGE), { code: 2 });
}

/* 写完再退：直接 process.exit 可能把还没写出去的截掉 */
main(process.argv.slice(2)).then(
  o => process.stdout.write(JSON.stringify(o).replace(/[\u0080-\uffff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n', () => process.exit(0)),
  e => process.stderr.write(e.message + '\n', () => process.exit(e.code === 2 ? 2 : 1))
);
