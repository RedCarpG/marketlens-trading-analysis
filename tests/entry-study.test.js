// 条件单检验（tools/entry-study.js）：不偷看未来、分段回放和一次跑完一样
const test = require('node:test');
const assert = require('node:assert/strict');
const { replay, replayAll, walk, boot } = require('../tools/entry-study');

const view = s => ({ ts: s.ts, want: s.want, n: s.n, d: s.d, ev: s.ev && { ...s.ev } });

test('不偷看未来：把某一刻之后的K线整个换掉，这一刻以前的条件单不变', () => {
  const all = walk(3, '1d', 1000),
    at = all['1d'][850].timestamp,
    cutAll = Object.fromEntries(
      Object.entries(all).map(([k, b]) => [
        k,
        b.map(x => {
          const end = k === '1d' ? x.timestamp + 864e5 : k === '1w' ? x.timestamp + 6048e5 : x.timestamp + 31 * 864e5;
          return end <= at + 864e5 ? x : { ...x, open: 1, high: 9e5, low: 0.5, close: 7e5 };
        }),
      ])
    ),
    a = replay(all, { tf: '1d', to: at }).steps.map(view),
    b = replay(cutAll, { tf: '1d', to: at }).steps.map(view);
  assert.ok(a.length > 300 && a.some(s => s.ev));
  assert.deepEqual(b, a);
});

test('分段并行回放和一次跑完结果一样', async () => {
  const all = walk(5, '1d', 900),
    a = replay(all, { tf: '1d' }),
    b = await replayAll(all, { tf: '1d' }, 3),
    seen = new Set();
  for (const s of a.steps) if (s.ev) seen.has(s.ev.ts) ? delete s.ev : seen.add(s.ev.ts);
  assert.deepEqual(b.steps.map(view), a.steps.map(view));
});

test('成块重抽：均值不变，区间包住均值；全是同一个数时区间收成一点', () => {
  const rows = Array.from({ length: 60 }, (_, i) => ({ ts: i, v: (i % 7) - 3 })),
    r = boot(rows, x => x.v, t => Math.floor(t / 5));
  assert.ok(Math.abs(r.mean - rows.reduce((s, x) => s + x.v, 0) / 60) < 1e-9);
  assert.ok(r.lo < r.mean && r.hi > r.mean);
  const c = boot(rows, () => 2, t => t);
  assert.deepEqual([c.lo, c.hi], [2, 2]);
});
