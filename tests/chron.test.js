// 大事记（web/js/chron-data.js 的数据、web/js/chron.js 里的纯计算）：数据的规矩、转折和条目怎么对上、覆盖率和巧合的底数怎么量
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadCore } = require('./load-core');

const get = loadCore(Date.UTC(2026, 10, 29, 12));
for (const f of ['chron-data.js', 'chron.js']) get(fs.readFileSync(path.join(__dirname, '..', 'web', 'js', f), 'utf8'));
const CHRON = get('CHRON'),
  [chronTurns, chronMatch, chronCover, chronIn, pivots, nxt, bkt] = [
    'chronTurns',
    'chronMatch',
    'chronCover',
    'chronIn',
    'pivots',
    'nxt',
    'bkt',
  ].map(get);
const plain = v => JSON.parse(JSON.stringify(v));
const ITEMS = CHRON.gold.items;

test('数据：每条都有日期、标题、不超过 40 字的说法、至少一个 https 来源；按日期从旧到新、不重复', () => {
  assert.ok(ITEMS.length >= 20 && ITEMS.length <= 35, `条数 ${ITEMS.length}`);
  const day = /^\d{4}-\d{2}-\d{2}$/;
  ITEMS.forEach((x, i) => {
    const at = `第 ${i + 1} 条（${x.d}）`;
    assert.match(x.d, day, at);
    assert.equal(new Date(x.d + 'T00:00:00Z').toISOString().slice(0, 10), x.d, at + ' 日期不存在');
    if (x.e != null) {
      assert.match(x.e, day, at);
      assert.ok(x.e > x.d && Date.parse(x.e) - Date.parse(x.d) <= 14 * 864e5, at + ' 起止');
    }
    assert.ok(typeof x.t == 'string' && x.t.length >= 4 && x.t.length <= 40 && !/\n/.test(x.t), at + ' 标题');
    assert.ok(typeof x.s == 'string' && x.s.length >= 6 && [...x.s].length <= 40, at + ` 说法 ${[...x.s].length} 字`);
    assert.ok(Array.isArray(x.src) && x.src.length >= 1, at + ' 来源');
    x.src.forEach(s => {
      assert.ok(s.n && typeof s.n == 'string', at + ' 来源名');
      assert.match(s.u, /^https:\/\/[a-z0-9.-]+\.[a-z]{2,}\/\S*$/i, at + ' 链接');
    });
    if (i) assert.ok(ITEMS[i - 1].d < x.d, at + ' 顺序');
  });
  assert.ok(ITEMS[0].d >= CHRON.gold.from && ITEMS[ITEMS.length - 1].d <= CHRON.gold.checked);
});

test('措辞：标题和说法里不写原因、不写预测', () => {
  const bad = /因为|导致|所以|因此|使得|引发了|会涨|会跌|将涨|将跌|看涨|看跌|建议|应该买|应该卖/;
  ITEMS.forEach(x => {
    assert.doesNotMatch(x.t, bad, x.d + ' 标题');
    assert.doesNotMatch(x.s, bad, x.d + ' 说法');
  });
});

/* 周线：从 2025-01-06（周一）起每周一根；价格先涨到第 10 周、跌到第 20 周、再涨，转折清楚 */
const W0 = Date.UTC(2025, 0, 6),
  WK = 7 * 864e5;
const weekly = n =>
  Array.from({ length: n }, (_, i) => {
    const c = 100 + (i <= 10 ? i * 5 : i <= 20 ? 50 - (i - 10) * 4 : 10 + (i - 20) * 3);
    return { timestamp: W0 + i * WK, open: c - 1, high: c + 2, low: c - 2, close: c, volume: 1 };
  });

test('chronTurns：pivots 的高低点配上是第几根K线，按时间排', () => {
  const bs = weekly(30),
    t = plain(chronTurns(bs, pivots(bs, 2, 3)));
  assert.deepEqual(
    t.map(x => [x.i, x.hi]),
    [
      [10, 1],
      [20, 0],
    ]
  );
  assert.equal(t[0].ts, W0 + 10 * WK);
  assert.equal(t[0].p, bs[10].high);
});

test('chronMatch：周线看转折那一周和前后各一周，沾上边就算；对不上的 ev 是空的', () => {
  const bs = weekly(30),
    turns = chronTurns(bs, pivots(bs, 2, 3)),
    d = k => new Date(W0 + k * 864e5).toISOString().slice(0, 10),
    items = [
      { d: d(9 * 7 - 1), t: '差一天够不着' }, // 第 8 周的周日
      { d: d(9 * 7), t: '前一周的周一' },
      { d: d(10 * 7 + 3), t: '当周' },
      { d: d(11 * 7 + 6), t: '后一周的周日' },
      { d: d(12 * 7), t: '再后一周' },
      { d: d(18 * 7), e: d(19 * 7), t: '一段日子，尾巴沾上低点的前一周' },
    ],
    m = plain(chronMatch(bs, turns, items, '1w'));
  assert.deepEqual(
    m[0].ev.map(x => x.t),
    ['当周', '前一周的周一', '后一周的周日']
  );
  assert.deepEqual(
    m[1].ev.map(x => x.t),
    ['一段日子，尾巴沾上低点的前一周']
  );
  assert.deepEqual(
    plain(chronMatch(bs, turns, [], '1w')).map(x => x.ev.length),
    [0, 0]
  );
  /* 月线只看当月（n = 0）：窗口收窄以后前后一周的不算 */
  assert.deepEqual(
    plain(chronMatch(bs, turns, items, '1w', 0))[0].ev.map(x => x.t),
    ['当周']
  );
});

test('chronCover：转折里对得上的占多少，随便一根碰上的机会有多大', () => {
  const bs = weekly(30),
    pv = pivots(bs, 2, 3),
    day = new Date(W0 + 10 * WK).toISOString().slice(0, 10),
    r = plain(chronCover(bs, pv, [{ d: day }], '1w'));
  assert.deepEqual([r.turns, r.matched, r.bars], [2, 1, 30]);
  assert.equal(r.base, 3 / 30, '一条条目盖住当周和前后各一周');
  assert.equal(plain(chronCover(bs, pv, [{ d: day }], '1w', 1, W0 + 15 * WK)).turns, 1, 'from 以后的才算');
});

/* 巧合的底数不用价格就能量：近 5 年每周一根，按页面同样的窗口，有多少周碰得上至少一条 */
test('底数：近 5 年随便挑一周，前后一周内有大事记条目的占三成上下（写进 SPEC 3.3.21 的那个数）', () => {
  const end = bkt('1w', Date.UTC(2026, 10, 29)),
    bs = [];
  for (let t = bkt('1w', Date.UTC(2021, 11, 1)); t <= end; t += WK) bs.push({ timestamp: t });
  const hit = n =>
    bs.filter(
      (b, i) =>
        chronIn(ITEMS, bs[Math.max(0, i - n)].timestamp, nxt('1w', bs[Math.min(bs.length - 1, i + n)].timestamp), 0)
          .length
    ).length;
  const r = [0, 1, 2].map(n => +(hit(n) / bs.length).toFixed(3));
  if (process.env.CHRON_PRINT) console.log('weeks', bs.length, 'base n=0,1,2', r);
  assert.ok(r[0] < r[1] && r[1] < r[2]);
  assert.ok(r[1] > 0.2 && r[1] < 0.45, `前后一周 ${r[1]}`);
});

/* 来源链接逐个请求一遍：要联网，平时不跑。CHRON_LINKS=1 node --test tests/chron.test.js
   （机器要经代理上网时前面再加 NODE_USE_ENV_PROXY=1，Node 自带的 fetch 默认不走代理。）
   被网站挡住的（401 / 403）和真打不开的（404、连不上）分开：前一种只列出来请人点开看，后一种算没过 */
test('来源链接打得开（要联网）', { skip: !process.env.CHRON_LINKS && '平时不跑：CHRON_LINKS=1 才请求' }, async () => {
  const bad = [];
  for (const x of ITEMS)
    for (const s of x.src) {
      try {
        const r = await fetch(s.u, {
          /* 要像浏览器：只写 Mozilla/5.0 的话 mining.com 回 403 */
          headers: {
            'user-agent':
              'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36',
          },
          redirect: 'follow',
          signal: AbortSignal.timeout(20e3),
        });
        /* 401 / 403 多半是网站挡程序（彭博、路透），不算打不开，但列出来请人点一下 */
        if (!r.ok) bad.push(`${x.d} ${r.status} ${s.u}`);
      } catch (e) {
        bad.push(`${x.d} ${e.message} ${s.u}`);
      }
    }
  assert.deepEqual(
    bad.filter(b => !/ (401|403) /.test(b)),
    [],
    '打不开的'
  );
  if (bad.length) console.log('被网站挡住、要人点开看的：\n' + bad.join('\n'));
});
