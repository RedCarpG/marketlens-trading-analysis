/* 图右侧价位标签的上下排布（纯计算，marks.js 的 fbLabels 用，测试 tests/lablay.test.js）。
   L：[{ y 价位在画面上的位置, pri }]；G：相邻标签中心至少隔多远；lo / hi：能放的范围。返回留下的标签，ay 是排好的位置，按 y 从上到下。
   1. 挤在一起的一组整体居中散开，每个标签离自己的价位尽量近（以前只往下推，越靠下的离自己的线越远）；
   2. 还有标签要挪开 far（默认半个间距：两条叠在一起时各让一半，刚好都留得下）以上时，从那一组里收起 pri 最小的一条再排，直到挪得不远。pri 3（我的持仓、止损止盈、我画的线）永远不收。
      收起的只是字，线照画；支撑阻力在“关键价位”和底部摘要里有，入场参考在条件单里有 */
function layLabels(L, { G, lo, hi, far = G / 2 }) {
  let S = [...L].sort((a, b) => a.y - b.y);
  for (;;) {
    /* 相邻的组一碰到就并成一组，组中心取“各自想待的位置”的平均 */
    const gs = [];
    for (const l of S) {
      let g = { m: [l], c: l.y };
      while (gs.length) {
        const p = gs[gs.length - 1];
        if (g.c - ((g.m.length - 1) * G) / 2 - (p.c + ((p.m.length - 1) * G) / 2) >= G) break;
        gs.pop();
        const m = [...p.m, ...g.m];
        g = { m, c: m.reduce((s, q) => s + q.y, 0) / m.length };
      }
      gs.push(g);
    }
    const R = gs.flatMap((g, k) =>
      g.m.map((l, i) => ({ ...l, src: l, g: k, ay: g.c + (i - (g.m.length - 1) / 2) * G }))
    );
    R.forEach((l, i) => (l.ay = Math.max(l.ay, i ? R[i - 1].ay + G : lo)));
    for (let i = R.length - 1; i >= 0; i--) R[i].ay = Math.min(R[i].ay, i == R.length - 1 ? hi : R[i + 1].ay - G);
    const off = l => Math.abs(l.ay - l.y),
      bad = new Set(R.filter(l => off(l) > far).map(l => l.g)),
      drop = R.filter(l => bad.has(l.g) && l.pri < 3).sort((a, b) => a.pri - b.pri || off(b) - off(a))[0];
    if (!drop) return R.map(({ src, g, ...l }) => l);
    S = S.filter(l => l !== drop.src);
  }
}
