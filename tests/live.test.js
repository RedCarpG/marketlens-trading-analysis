// web/js/live.js：实时连接断了自己重连、断线期间缺的K线怎么判断和接上
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { loadCore } = require('./load-core');

const src = fs.readFileSync(path.join(__dirname, '../web/js/live.js'), 'utf8');
const { keepWS, missedBars, joinBars } = new Function('nxt', src + ';return { keepWS, missedBars, joinBars }')(
  loadCore()('nxt')
);

function rig(t, opt) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const socks = [],
    msgs = [],
    states = [];
  class WS {
    constructor(url) {
      this.url = url;
      socks.push(this);
    }
    close() {
      this.closed = true;
      if (this.onclose) this.onclose({ code: 1005 });
    }
  }
  const stop = keepWS(
    'ws://x',
    e => msgs.push(e.data),
    s => states.push(s),
    { WS, ...opt }
  );
  return { socks, msgs, states, stop, tick: ms => t.mock.timers.tick(ms) };
}

test('断开后自动重连，间隔逐次加倍、最长 30 秒；收到消息后重新从 1 秒算', t => {
  const r = rig(t);
  r.socks[0].onopen();
  r.socks[0].onmessage({ data: 'a' });
  for (const wait of [1, 2, 4, 8, 16, 30, 30]) {
    const n = r.socks.length;
    r.socks[n - 1].onclose({ code: 1006 });
    r.tick(wait * 1e3 - 1);
    assert.equal(r.socks.length, n, `${wait} 秒前不该重连`);
    r.tick(1);
    assert.equal(r.socks.length, n + 1);
  }
  const s = r.socks.at(-1);
  s.onopen();
  s.onmessage({ data: 'b' });
  s.onclose({ code: 1011 });
  r.tick(1e3);
  assert.equal(r.socks.length, 9);
  assert.deepEqual(r.msgs, ['a', 'b']);
  assert.deepEqual(r.states, [1, 0, 0, 0, 0, 0, 0, 0, 1, 0]);
});

test('主动关闭、代理明确拒绝（1008）都不重连；等着重连时关掉也不再连', t => {
  const a = rig(t);
  a.stop();
  a.tick(60e3);
  assert.equal(a.socks.length, 1);
  assert.deepEqual(a.states, []);
  t.mock.timers.reset();
  const b = rig(t);
  b.socks[0].onclose({ code: 1008 });
  b.tick(60e3);
  assert.equal(b.socks.length, 1);
  t.mock.timers.reset();
  const c = rig(t);
  c.socks[0].onclose({ code: 1006 });
  c.stop();
  c.tick(60e3);
  assert.equal(c.socks.length, 1);
});

test('stall：太久没有消息当成断了；不给 stall 的（休市会没有报价）不受影响', t => {
  const a = rig(t, { stall: 60e3 });
  a.socks[0].onopen();
  a.tick(50e3);
  a.socks[0].onmessage({ data: 1 });
  a.tick(59e3);
  assert.equal(a.socks.length, 1);
  a.tick(1e3);
  assert.equal(a.socks[0].closed, true);
  a.tick(1e3);
  assert.equal(a.socks.length, 2);
  a.socks[0].onmessage({ data: '旧连接' });
  assert.deepEqual(a.msgs, [1]);
  t.mock.timers.reset();
  const b = rig(t);
  b.socks[0].onopen();
  b.tick(864e5);
  assert.equal(b.socks.length, 1);
});

const H = 36e5,
  T = Date.UTC(2026, 11, 29, 8);
const bar = (i, close) => ({ timestamp: T + i * H, close });

test('missedBars：一直看着的正常换根不算；隔了整根、或没看着它走完都算；同一根不算', () => {
  assert.equal(missedBars('1h', T, T + H, 900), false);
  assert.equal(missedBars('1h', T, T, Infinity), false);
  assert.equal(missedBars('1h', T, T + 2 * H, 900), true);
  assert.equal(missedBars('1h', T, T + H, 61e3), true);
  assert.equal(missedBars('1h', T, T + H, Infinity), true);
});

test('joinBars：补上中间缺的、改正没走完的那根，最后一根用推送的；历史还没到新的一根时先不接', () => {
  const own = [bar(0, 1), bar(1, 2), bar(2, 2.5), bar(5, 9.9)],
    hist = [bar(1, 2), bar(2, 3), bar(3, 4), bar(4, 5), bar(5, 9)];
  assert.deepEqual(joinBars(hist, own, T + 5 * H), [
    bar(0, 1),
    bar(1, 2),
    bar(2, 3),
    bar(3, 4),
    bar(4, 5),
    bar(5, 9.9),
  ]);
  assert.equal(joinBars(hist.slice(0, 4), own, T + 5 * H), null);
  assert.equal(joinBars([], own, T), null);
  /* 历史比手里的还新：用历史的最后一根 */
  assert.deepEqual(joinBars(hist, own.slice(0, 3), T + 2 * H).at(-1), bar(5, 9));
});
