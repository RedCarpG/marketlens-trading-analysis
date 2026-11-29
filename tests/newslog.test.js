// 新闻标题存档（server/newslog.js）：按发布日期分文件、去重、每天每种语言的上限、过期清理、定时那一轮
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createNewsLog } = require('../server/newslog');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ml-newslog-'));
const T = Date.UTC(2026, 10, 29, 12);
const it = (id, ts, extra = {}) => ({
  id,
  title: '标题 ' + id,
  source: '来源',
  link: 'https://example.com/' + id,
  ts,
  ...extra,
});

test('add：按标题自己的发布日期（UTC）分文件，同一天同一语言里同一个 id 只存一次', () => {
  const dir = tmp(),
    log = createNewsLog({ dir, now: () => T });
  assert.equal(log.add('gold', 'zh', [it('a', T), it('b', T - 864e5), it('a', T)]), 2);
  assert.equal(log.add('gold', 'zh', [it('a', T), it('c', T)]), 1);
  assert.equal(log.add('gold', 'en', [it('a', T)]), 1, '另一种语言各算各的');
  assert.deepEqual(log.days('gold'), [
    { day: '2026-11-28', n: 1 },
    { day: '2026-11-29', n: 3 },
  ]);
  const got = log.get('gold', '2026-11-28', '2026-11-29');
  assert.deepEqual(
    got.map(d => [d.day, d.items.map(x => x.lang + x.id).join()]),
    [
      ['2026-11-28', 'zhb'],
      ['2026-11-29', 'zha,zhc,ena'],
    ]
  );
  assert.deepEqual(Object.keys(got[0].items[0]), ['id', 'lang', 'title', 'source', 'link', 'ts', 'off']);
  assert.deepEqual(log.days('btc'), []);
});

test('add：没有标题、没有 id 的不存；链接不是 http(s) 的存成空；主题名不对的不存', () => {
  const dir = tmp(),
    log = createNewsLog({ dir, now: () => T });
  assert.equal(
    log.add('gold', 'zh', [{ id: 'x' }, { title: 't' }, null, it('ok', T, { link: 'javascript:alert(1)' })]),
    1
  );
  assert.equal(log.get('gold', '2026-11-29', '2026-11-29')[0].items[0].link, '');
  assert.equal(log.add('../etc', 'zh', [it('a', T)]), 0);
  assert.equal(log.add('gold', 'zh', 'x'), 0);
  assert.deepEqual(fs.readdirSync(dir), ['gold']);
});

test('add：没有发布时间的记在第一次见到的那天，第二天再见到不重复存', () => {
  const dir = tmp();
  let now = T;
  const log = createNewsLog({ dir, now: () => now });
  assert.equal(log.add('macro', 'zh', [it('n', null)]), 1);
  now = T + 864e5;
  assert.equal(log.add('macro', 'zh', [it('n', null), it('m', null)]), 1);
  assert.deepEqual(log.days('macro'), [
    { day: '2026-11-29', n: 1 },
    { day: '2026-11-30', n: 1 },
  ]);
});

test('每个主题每天每种语言最多 cap 条，先到先存', () => {
  const dir = tmp(),
    log = createNewsLog({ dir, now: () => T, cap: 3 });
  assert.equal(
    log.add(
      'gold',
      'zh',
      [1, 2, 3, 4, 5].map(i => it('i' + i, T))
    ),
    3
  );
  assert.equal(log.add('gold', 'zh', [it('i9', T)]), 0);
  assert.equal(log.add('gold', 'en', [it('i9', T)]), 1);
});

test('get：最多给 7 天；日期格式不对给空', () => {
  const dir = tmp(),
    log = createNewsLog({ dir, now: () => T });
  for (let k = 0; k < 10; k++) log.add('gold', 'zh', [it('d' + k, T - k * 864e5)]);
  assert.equal(log.get('gold', '2026-11-20', '2026-11-29').length, 7);
  assert.deepEqual(log.get('gold', '2026-11-2', '2026-11-29'), []);
});

test('prune：超过保留期的文件删掉，别的不动', () => {
  const dir = tmp(),
    log = createNewsLog({ dir, now: () => T, keepDays: 5 });
  log.add('gold', 'zh', [it('old', T - 9 * 864e5), it('new', T - 2 * 864e5)]);
  fs.writeFileSync(path.join(dir, 'gold', 'notes.txt'), 'x');
  assert.equal(log.prune(), 1);
  assert.deepEqual(fs.readdirSync(path.join(dir, 'gold')).sort(), ['2026-11-27.json', 'notes.txt']);
});

test('start 的一轮：每个主题 × 语言取一遍；有一组取不到不影响别的', async () => {
  const dir = tmp(),
    warns = [],
    log = createNewsLog({ dir, now: () => T, warn: m => warns.push(m) }),
    job = log.start({
      topics: ['gold', 'macro'],
      langs: ['zh', 'en'],
      first: 1e9,
      every: 1e9,
      fetchNews: async (topic, lang) => {
        if (topic == 'macro' && lang == 'en') throw new Error('连不上');
        return { items: [it(topic + lang, T)] };
      },
    });
  assert.equal(await job.run(), 3);
  job.stop();
  assert.equal(warns.length, 1);
  assert.equal(log.days('gold')[0].n, 2);
  assert.equal(log.days('macro')[0].n, 1);
});
