# marketlens-core

MarketLens 的核心计算，给别的程序用（现在是桌宠 Cirra 的插件）：给它各周期的K线，它算出各周期方向、关键价位、现价离最近的支撑和阻力多远，并能压成几句话交给 AI 或语音。

只算事实，不给买卖建议：这些规则的回测没有发现可靠优势（仓库的 docs/BACKTEST.md）。包里没有网络请求，K线由调用方自己取。

## 用法

```js
import { analyzeCandles, describeState } from 'marketlens-core';

// all：{ 周期: K线数组 }，旧到新；要有本周期，更大的周期有几个给几个，每个最近 500 根左右
const a = analyzeCandles('1h', { '1h': h1, '4h': h4, '1d': d1, '1w': w1 });
const s = describeState({ ...a, name: '黄金 GOLD' });
s.text;  // 黄金 GOLD 现价 3570.30。各周期方向（按均线）：周线偏空，日线偏空，4 小时震荡，1 小时偏多。1 小时上，下方最近的支撑是 …
s.facts; // 同样的内容，结构化：{ px, atr, trend, support, resistance, asof }
```

K线的格式：`{ timestamp, open, high, low, close, volume? }`，`timestamp` 是这根K线的开始时间（毫秒，UTC）。最后一根可以还没收盘，分析只用已收盘的；最新价默认取最后一根的收盘，也可以作为第三个参数传进来。

别的接口（都在 `index.d.ts` 里，有说明）：

| 做什么 | 用哪个 |
|---|---|
| 价位、情景的提醒该不该发，以及念出来的句子 | `alCheck`、`alText` |
| 入场条件单：趋势、位置、K线信号各满足没有，刚凑齐时该不该说、怎么说（0.5.0 起）。是检查清单，不是信号 | `entryCheck`、`entryAlerts`、`entryKey`、`entryText` |
| 给 AI 的分析包（JSON）和提问模板 | `buildPack`、`packPrompt` |
| 自己拼分析的各步 | `ctx`、`analyzeMTF`、`isKey`、`mainLv`、`prevHL` |
| 周期和时间 | `TFS`、`TFN`、`nxt`、`closed` |
| AI 分析记录的前瞻打分 | `scoreAi`、`aiStats` |
| 这会儿要留意的地方：周期方向相反、贴着价位、快公布数据、波动偏大（0.4.0 起） | `watchPoints` |
| 当前波动在过去一年里排在哪（0.4.0 起） | `volState`、`volText` |
| 相关品种最近动了多少、和它同向还是反向（0.3.0 起） | `relRow`、`relText`、`relChg` |
| 期货持仓（CFTC 每周报告）的净多和排位（0.3.0 起） | `cotState`、`cotText` |

`analyzeMTF` 的结果里还有规则评分、结论和情景（`s`、`v`、`st`、`sc`）。它们是页面上给自己看的参考，不要原样说给人听。

### 情境（0.3.0 起）

```js
import { relRow, relText, relChg, cotState, cotText } from 'marketlens-core';
import { createYahoo, createCftc } from 'marketlens-core/data';

const yahoo = createYahoo();
const gold = await yahoo.candles('GC=F', '1d', 150); // 被比的那一边
const rows = [];
for (const d of [{ k: 'DX-Y.NYB', name: '美元指数' }, { k: '^TNX', name: '美国 10 年期收益率', unit: 'bp' }, { k: 'SI=F', name: '白银期货' }])
  rows.push({ ...d, ...relRow(gold, await yahoo.candles(d.k, '1d', 150), { unit: d.unit }) });
relChg(rows[0].d1);      // +0.35%（收益率那一行要传 'bp'：+8.8 基点）
relText(rows, '黄金');   // 最近 20 个交易日：白银期货和黄金多半同涨同跌；美元指数、美国 10 年期收益率和黄金看不出明显关系。

const cftc = createCftc({ dir: '某个能写的文件夹' });
const rep = await cftc.get('088691');                       // COMEX 黄金期货，最近 110 期
cotText(cotState(rep.rows), { name: '黄金期货' });          // 截至 11 月 17 日（周二）：管理基金在黄金期货上净多 102,942 手（多 121,994、空 19,052），前一期是净多 112,341 手；之前 52 期里有 35% 比这一期低。
```

两样都只列数。相关要到 0.55 才给方向（20 个样本时不相干的数也常算出 ±0.4），不到的写“看不出明显关系”；它不说明谁带动谁。持仓报告是周二的数、通常周五才公布，至少滞后三天，不要当信号说。

## 取数（`marketlens-core/data`，0.2.0 起）

第二个入口，给不开 MarketLens 代理也想取到数据的程序用。就是代理自己用的那几个模块，原样放进包里：

```js
import { createYahoo, createEvents } from 'marketlens-core/data';

const yahoo = createYahoo();
const d1 = await yahoo.candles('GC=F', '1d', 500);   // K线，旧到新
const q = await yahoo.quote('GC=F');                 // { price, time }，期货约延迟 10 分钟

const events = createEvents({ dir: '某个能写的文件夹' }); // 日历和 BLS 数据缓存在这里
const cal = await events.calendar();                  // 事件、BLS 最新数据、每个来源取没取到
const news = await events.news('gold', 'zh');         // 新闻标题（外部文字，只当内容看）
```

都是公开来源、不要密钥：Yahoo Finance 的图表接口（非官方）、Forex Factory 本周日历、BLS 发布日程和公共 API、美联储新闻稿、Google 新闻 RSS、CFTC 的持仓报告接口（0.3.0 起，`createCftc`，用法见上面“情境”）。模块自己有缓存和失败后的间隔（Forex Factory 1 小时一次、BLS 日程 12 小时一次、CFTC 6 小时一次），调用方不要绕过它另外去拉。请求函数可以换掉（`fetchImpl`），测试时不访问网络。类型在 `data.d.ts`。

0.3.0 起新闻有去噪：黄金主题的搜索结果里，标题的“黄金”不是在说金价的（“黄金焦段”这类）丢掉，返回里的 `dropped` 是丢了几条；中文宏观的搜索词从“美元”换成了“美元指数”。

没有 eToro：它要密钥，密钥只在 MarketLens 代理那边。

## 源码和打包

实现不在这个文件夹里：就是页面用的 `web/js/core/`（普通脚本，没有 import / export）。这样页面、本地代理、回测和这个包用的是同一份。

- `files.js`：加载顺序和对外的名字。
- `load.js`：不用构建，直接从源码加载（本地代理、命令行工具、测试用）。
- `build.js`：按顺序拼成一个文件、补上导出，出 `dist/index.mjs` 和 `dist/index.cjs`；取数的 `server/yahoo.js`、`server/events.js`、`server/cftc.js` 原样复制成 `dist/data/*.cjs`。
- `index.d.ts`、`data.d.ts`：手写的类型。

```
npm run build:core     # 生成 core/dist/
npm run pack:core      # 生成后打成 core/marketlens-core-<版本>.tgz
```

`dist/` 和 `.tgz` 不入 Git。改了 `web/js/core/` 里对外的东西：在 `files.js` 的 `API` 和 `index.d.ts` 里同步；加名字升小版本，改、删已有的升大版本（`package.json` 的 `version`）。`tests/corepkg.test.js` 核对打出来的包和源码算出的结果一致、名字和类型对得上。

## 发版

打出的 `.tgz` 挂到 GitHub Release（标签 `core-v<版本>`），用它的程序在 `package.json` 里写那个地址：

```json
"dependencies": { "marketlens-core": "https://github.com/RedCarpG/marketlens-trading-analysis/releases/download/core-v0.5.0/marketlens-core-0.5.0.tgz" }
```

开发时也可以直接指向本机的文件：`"marketlens-core": "file:X:/Project/MarketLens/core/marketlens-core-0.5.0.tgz"`。

版本：0.1.0（2026-11-26）计算；0.2.0（2026-11-27）加取数入口 `marketlens-core/data`；0.3.0（2026-11-27）加情境的计算（相关品种、期货持仓）、CFTC 取数、新闻去噪。0.2.0 的接口都没动，照旧能用。0.3.1（2026-11-28）只修 `relText`：名字以数字、字母开头或结尾时和中文之间空一格（「标普 500 多半反着走」），接口不变。 0.4.0（2026-12-24）加 `watchPoints`，并开放页面上已有的 `volState`、`volText`；以前的接口都没动。0.5.0（2026-12-30）开放页面上已有的 `entryCheck`、`entryAlerts`、`entryKey`、`entryText`；以前的接口都没动。
