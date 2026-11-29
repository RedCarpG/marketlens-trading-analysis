'use strict';
/* 新闻标题存档（SPEC 3.3.21 的 B）：新闻源只给最近两天的标题，过去的转折查不到当时在说什么。
   从装上这一版起，代理每天把取到的标题存下来：var/news/<主题>/<YYYY-MM-DD>.json（不入 Git，NEWS_LOG_DIR 可改位置），
   一天一个文件，里面是 [{ id, lang, title, source, link, ts, off }]。以后图上的转折形成时，页面能列出那一两天存下的标题。
   - 哪一天：按标题自己的发布时间（UTC）；没有时间的记在第一次见到的那天。同一天、同一语言里同一个 id 只存一次；
   - 每个主题、每天、每种语言最多存 cap 条（默认 60，先到先存）；超过 keepDays（默认 730 天，两年）的文件删掉；
   - 大小（估计，没在真实数据上量过）：一条约 0.4 KB（Google 新闻的链接很长），3 个主题 × 2 种语言 × 60 条 ≈ 每天最多 150 KB，
     一年最多 55 MB 上下，两年封顶 110 MB 上下；代理没开的日子不存，实际会少；
   - 这里不发请求：标题由调用方（server/index.js）从 events.js 的 news() 取来交给 add()。存的是第三方 RSS 的标题，未经核实。 */
const fs = require('fs');
const path = require('path');

const TOPIC_RE = /^[a-z]{2,12}$/,
  DAY_RE = /^\d{4}-\d{2}-\d{2}$/;
const dayOf = ts => new Date(ts).toISOString().slice(0, 10);

function createNewsLog({ dir, now = () => Date.now(), keepDays = 730, cap = 60, warn = console.warn }) {
  const file = (topic, day) => path.join(dir, topic, day + '.json');
  function read(topic, day) {
    try {
      const j = JSON.parse(fs.readFileSync(file(topic, day), 'utf8'));
      return Array.isArray(j) ? j : [];
    } catch {
      return [];
    }
  }
  function write(topic, day, list) {
    const f = file(topic, day);
    fs.mkdirSync(path.dirname(f), { recursive: true });
    fs.writeFileSync(f + '.tmp', JSON.stringify(list));
    fs.renameSync(f + '.tmp', f);
  }
  /* 存一批标题（events.js 的 news() 给的 items）；返回新存了几条 */
  function add(topic, lang, items) {
    if (!TOPIC_RE.test(topic) || !/^[a-z]{2}$/.test(lang) || !Array.isArray(items)) return 0;
    const t = now(),
      by = new Map();
    for (const x of items) {
      if (!x || typeof x.title != 'string' || !x.title || typeof x.id != 'string' || !x.id) continue;
      const ts = Number.isFinite(x.ts) ? x.ts : null,
        day = dayOf(ts != null ? ts : t);
      if (!by.has(day)) by.set(day, []);
      by.get(day).push({
        id: x.id.slice(0, 80),
        lang,
        title: x.title.slice(0, 300),
        source: String(x.source || '').slice(0, 60),
        link: /^https?:\/\//i.test(x.link) ? String(x.link).slice(0, 1000) : '',
        ts,
        off: x.off ? 1 : 0,
      });
    }
    let n = 0;
    for (const [day, fresh] of by) {
      const list = read(topic, day),
        seen = new Set(list.map(r => r.lang + '|' + r.id));
      /* 没有发布时间的：前一天已经存过就不再存 */
      const prev = fresh.some(r => r.ts == null)
        ? new Set(read(topic, dayOf(Date.parse(day) - 864e5)).map(r => r.lang + '|' + r.id))
        : null;
      let have = list.filter(r => r.lang == lang).length,
        added = 0;
      for (const r of fresh) {
        const k = r.lang + '|' + r.id;
        if (have >= cap) break;
        if (seen.has(k) || (r.ts == null && prev.has(k))) continue;
        seen.add(k);
        list.push(r);
        have++;
        added++;
      }
      if (added) {
        try {
          write(topic, day, list);
          n += added;
        } catch (e) {
          warn(`[newslog] ${topic}/${day}: ${e.message}`);
        }
      }
    }
    return n;
  }
  /* 某个主题哪几天有存下来的、各几条（旧的在前） */
  function days(topic) {
    if (!TOPIC_RE.test(topic)) return [];
    let fs_ = [];
    try {
      fs_ = fs.readdirSync(path.join(dir, topic));
    } catch {
      return [];
    }
    return fs_
      .filter(f => DAY_RE.test(f.slice(0, -5)) && f.endsWith('.json'))
      .sort()
      .map(f => ({ day: f.slice(0, -5), n: read(topic, f.slice(0, -5)).length }));
  }
  /* from 到 to（含，YYYY-MM-DD，最多 7 天）存下的标题，按天给 */
  function get(topic, from, to) {
    if (!TOPIC_RE.test(topic) || !DAY_RE.test(from) || !DAY_RE.test(to)) return [];
    const a = Date.parse(from),
      b = Math.min(Date.parse(to), a + 6 * 864e5),
      out = [];
    for (let t = a; t <= b; t += 864e5) {
      const items = read(topic, dayOf(t));
      if (items.length) out.push({ day: dayOf(t), items });
    }
    return out;
  }
  /* 删掉超过保留期的文件；返回删了几个 */
  function prune() {
    const cut = dayOf(now() - keepDays * 864e5);
    let n = 0,
      topics = [];
    try {
      topics = fs.readdirSync(dir).filter(t => TOPIC_RE.test(t));
    } catch {
      return 0;
    }
    for (const topic of topics)
      for (const f of fs.readdirSync(path.join(dir, topic)))
        if (f.endsWith('.json') && DAY_RE.test(f.slice(0, -5)) && f.slice(0, -5) < cut) {
          try {
            fs.unlinkSync(path.join(dir, topic, f));
            n++;
          } catch (e) {
            warn(`[newslog] ${e.message}`);
          }
        }
    return n;
  }
  /* 定时存：启动后 first 毫秒一次，之后每 every 毫秒一次（默认 4 小时），每个主题 × 语言取一遍交给 add；每轮顺手清一次过期的。
     fetchNews(topic, lang) → { items }；某一组取不到就跳过，不影响别的 */
  function start({ topics, langs, fetchNews, every = 4 * 36e5, first = 90e3 }) {
    const run = async () => {
      let n = 0;
      for (const topic of topics)
        for (const lang of langs) {
          try {
            n += add(topic, lang, (await fetchNews(topic, lang)).items);
          } catch (e) {
            warn(`[newslog] ${topic}/${lang}: ${e.message}`);
          }
        }
      prune();
      return n;
    };
    const t1 = setTimeout(run, first),
      t2 = setInterval(run, every);
    t1.unref();
    t2.unref();
    return { run, stop: () => (clearTimeout(t1), clearInterval(t2)) };
  }
  return { add, days, get, prune, start, keepDays, cap };
}

module.exports = { createNewsLog, TOPIC_RE, DAY_RE };
