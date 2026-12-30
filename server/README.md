# MarketLens 本地代理

托管 `web/` 下的页面（只允许 html/css/js），提供可切换的只读行情数据服务：eToro（需密钥）、Yahoo Finance（无需密钥，非官方接口，期货约延迟 10 分钟）、本地长周期历史（`npm run import` 导入，var/history/），并拉取经济日历、BLS 官方数据与新闻。只监听本机，只调用行情与公开数据接口，不接入下单或账户接口。

## 启动

1. 项目根目录复制 `.env.example` 为 `.env`，填写 eToro 的 `ETORO_API_KEY`、`ETORO_USER_KEY`（只读权限即可，不需要任何写权限）。
2. 在 `server\` 下执行一次 `npm install`，之后 `npm start`。
3. 浏览器打开 http://127.0.0.1:8787/ ，左侧选“黄金 GOLD”；设置 → 数据源 可换成 Yahoo 或本地历史。

不填密钥也能启动：模拟、CSV、Binance、Yahoo、本地历史、经济日历与新闻照常可用，eToro 数据服务返回 503。

### 双击打开（Windows）

双击根目录的“启动 MarketLens.cmd”：没开着就在后台启动，再用浏览器打开页面；已经开着就只打开页面。窗口关掉后它还在后台运行，停止用 `powershell -File tools\autostart.ps1 stop`。想放在桌面，就给这个文件建一个快捷方式。

桌宠 Cirra 的行情插件也能启动、关闭、重启和更新它，不管是谁启动的；Cirra 退出后它照样运行。

### 开机自启（Windows，可选）

不用 Cirra、又想让它登录后自己在后台启动：

```powershell
powershell -File tools\autostart.ps1 install
```

- `install` 只在“启动”文件夹（`shell:startup`）里放一个快捷方式，并马上启动一次；`remove` 删掉它；`start` / `stop` / `status` 手动启停和查看。
- 后台运行时没有窗口，输出写到 `var\proxy.log`、`var\proxy.err.log`（每次启动覆盖）。
- 已经在后台跑着时再 `npm start` 会提示端口被占用；要在前台看输出，先 `stop`。改了 `.env` 或代理代码后 `stop` 再 `start`。

## 接口

| 接口 | 说明 |
|---|---|
| `GET /ping` | 给别的程序认它用：`{ app: "marketlens", version, api, busy, core }`。`version` 是软件版本，`api` 是对外接口的版本（改了意思或删了才加一），`core` 是 marketlens-core 的版本；`busy` 为真时正等着 AI 分析的回答，现在关掉会丢 |
| `GET /api/sources` | 各数据服务是否可用（eToro 是否配置密钥）、已导入的本地历史数据集（名称、周期、根数、起止） |
| `GET /api/fx?ccy=EUR\|CNY` | 汇率：`{ ccy, src, rates: [[日期, 1 美元 = ? 目标货币], …], now: { rate, time } }`，交易页把美元金额换成欧元 / 人民币用。优先 eToro 外汇品种日线（EURUSD 取倒数、USDCNH 离岸人民币，需行情密钥），取不到用 Yahoo（EUR=X、CNY=X）；缓存 10 分钟 |
| `GET /api/candles?src=&symbol=&interval=&count=` | 标准化K线数组（旧到新）；`src` 为 etoro / yahoo / history，`interval` 为 15m/1h/4h/1d/1w/1M，`count` 1–8000，默认 500；Yahoo 代码如 `GC=F`（需 URL 编码），本地历史为数据集名称如 `gc` |
| `WS /api/stream?src=&symbol=&interval=` | 推送标准化单根K线，同一 timestamp 为更新当前K线；附带 `qt`（最后一笔报价的时间，毫秒），页面用来判断交易中 / 休市。Yahoo 每 15 秒取一次最新价；本地历史没有实时 |
| `GET /api/etoro/candles`、`WS /api/etoro/stream` | 旧路径，等同 `src=etoro` |
| `GET /api/etoro/trades?symbol=&days=` | 我的已平仓交易（近 `days` 天，1–364，默认 364）；给了 symbol 只返回该品种 |
| `GET /api/etoro/positions?symbol=` | 我的当前持仓（含浮动盈亏、止损止盈）；给了 symbol 只返回该品种 |
| `GET /api/events/calendar` | 经济日历与 BLS 最新官方数据，见下文“经济日历与新闻” |
| `GET /api/events/news?topic=&lang=` | 新闻，`topic` 为 gold / btc / macro，`lang` 为 zh / en |
| `GET /api/cftc?code=` | CFTC 每周持仓报告里“管理基金”的多、空和总未平仓，最近 110 期；`code` 是 6 位合约代码（COMEX 黄金期货 `088691`），见下文“CFTC 每周持仓” |
| `GET /api/cirra/status` | 桌宠 Cirra 开没开、常驻预警看哪些（`watch`）、页面要不要显示“让 Cirra 分析”（`ask`），见下文“桌宠 Cirra 播报” |
| `POST /api/cirra/notify` | 让 Cirra 说一句 `{ text, kind }` |
| `POST /api/ai/analyze` | 请 Cirra 的 AI 分析一次 `{ prompt, meta }`，回整段回答（只有这两个地址收 POST）；成功的带 meta 记到 `var/ai/log.jsonl` |
| `GET /api/journal`、`POST /api/journal` | 交易日记与我的守则（只存在本机 `var/journal.json`，`JOURNAL_FILE` 可改）：GET 读整份；POST `{ rules }` 换整份守则，或 `{ key: "品种\|交易号", note }` 写一条日记（note 为空是删掉），或 `{ entries: { "品种\|交易号": { 周期: 记录 } } }` 记下开仓时的条件单（只补没记过的周期，不覆盖，一次最多 40 笔）。只收本机页面的 JSON，≤ 16 KB |
| `GET /api/ai/log?sym=&tf=` | AI 分析的记录（最近 200 条），页面按之后的K线打分 |
| `GET /api/store` | 本地K线存储概况：每个品种/周期已存根数与起止时间 |
| `GET /api/health` | 是否已配置行情密钥（keys）、交易密钥（trade）、实时报价口径 |

所有 `/api/` 请求只接受以 `127.0.0.1:端口` / `localhost:端口` 访问，带其他来源的 Origin 一律拒绝（防止其他网站通过 DNS 重绑定读取数据）。

## 软件没开时查一次（server/ask.js）

给别的程序用，跑一次就退，不用先开代理：

| 命令 | 标准输出 | 说明 |
|---|---|---|
| `node server/ask.js quote GOLD --json` | `{"schema":1,"symbol":"GOLD","price":2650.5,"time":1798624800000}` | eToro 的一笔实时报价，要行情密钥。`price` 按 `ETORO_PRICE`（默认买价 bid），`time` 是报价时间（毫秒，UTC），休市时是最后一笔的时间。最多等 15 秒 |
| `node server/ask.js watch --json` | `{"schema":1,"say":[{"kind":"dn","text":"…"}]}` | 把持仓看守和入场条件看守各跑一轮，有话要说就回，没有就是空数组。最多 40 秒 |

- 标准输出只有一份 JSON，中文写成 `\uXXXX`。出错时标准输出是空的，退出码不是 0（用法不对 2，别的 1），原因在标准错误。
- `watch` 的开关就是预警页“页面关着也说”里那几个，默认都关；关着时不取数、回空的。软件开着时也回空的，由它自己说。
- `kind`：`dn` / `up` 离止损 / 止盈近了，`ck` / `cko` 新开的一笔有守则没守 / 都守住了，`en` 入场条件凑齐。`text` 里有价位，没有金额、数量、盈亏。
- 回了就算说过，下次不再回。一次只跑一个，隔 1 到 10 分钟跑一次；隔了超过 30 分钟，止损 / 止盈会重新建立基准，不补说。
- 有话要说、但另一个看守出错时照样回，退出码是 0，问题写在标准错误。
- 1 小时图的 ATR 存在 `var/poswatch.json`，走到下一根才重取；4 小时起的K线用 `var/candles` 里存着的，走完一根才重取。入场条件要看现价，所以它开着时每次仍取一次 1 小时K线。

## 个人交易记录（只读）

- 使用单独的只读密钥 `ETORO_TRADE_API_KEY` / `ETORO_TRADE_USER_KEY`（不需要任何写权限）；与行情密钥分开（品种→instrumentId 的解析用行情密钥，交易密钥只调用下面两个交易接口）。
- 已平仓：`GET /api/v1/trading/info/trade/history?minDate=&page=&pageSize=100`，接口规定单次回看不超过 1 年，代理按页取（最多 20 页）并缓存 60 秒。
- 持仓：`GET /api/v1/trading/info/real/pnl` 的 `clientPortfolio.positions`（比 `/portfolio` 多了 `unrealizedPnL`），缓存 15 秒。只含手动持仓，不含跟单（mirrors）。
- eToro 部分时间字段不带时区，按 UTC 解析。

## 与 eToro 接口的对应（2026-10-22 按 api-portal.etoro.com 核对）

- 品种：`/api/v2/market-data/instruments?symbols=GOLD` 按 symbol 精确解析为 instrumentId 并缓存（GOLD = 18，"Gold (Non Expiry)"）；也可在 `.env` 用 `ETORO_SYMBOL_MAP=GOLD=18` 直接指定。v1 的 search 是前缀匹配且分页，GOLD 会被 GOLD.24-7 和各期货合约挤出第一页，所以不用。
- K线：`/api/v1/market-data/instruments/{id}/history/candles/desc/{interval}/1000`。只能取最近 1000 根，没有起止时间参数。
- **月线**：eToro 不提供。近期月份由日线聚合（1000 根日线约 4 年）；更早的月份由周线按周起始日归月，跨月的那一周会有偏差。
- 实时：连接 `wss://ws.etoro.com/ws`，先 `Authenticate`（密钥在 WSS 消息里发给 eToro），再订阅 `instrument:<id>`，用报价推进当前K线；多个页面共用一条上游连接，最多每 300ms 推送一次。文档称该频道无需鉴权，实测未鉴权会返回 `SessionNotAuthenticated`。上游约每秒一条报价，偶尔发送非 JSON 帧（`\u0000`），已忽略。
- 限速：文档写每分钟 60–120 次（市场数据接口共享额度）。代理按周期缓存 20 秒到 10 分钟，一次页面加载约 7 次上游请求。

## 真实联调记录

真实密钥的联调结果记在本地笔记 `docs/private/LOCAL_NOTES.md`（不入 Git）。要点已体现在上面的接口说明里：报价口径为 Bid、CFD 成交量为 0、实时需先鉴权。

## 待定

- `GOLD` 是跟踪黄金的 CFD，不是 GC 期货（同一时刻比 Micro Gold Dec26 期货低约 14 美元）。eToro 也有 Micro Gold 期货（如 `GOLD.DEC26`，ID 207010，乘数 10，有真实成交量），价格与 GC 相同，但每个合约只有上市以来的历史（Dec26 只有约 223 根日线、45 根周线），做多周期需要跨合约拼接连续合约。

## 经济日历与新闻（server/events.js）

全部是公开来源，不需要密钥；代理在服务器端拉取并缓存，页面只能选预设的主题和语言，代理不会去访问页面传来的任意地址。标题等外部文字只当作数据：去掉标签后返回，页面转义后显示。

| 来源 | 地址 | 内容 | 缓存 |
|---|---|---|---|
| Forex Factory 本周日历 | `nfs.faireconomy.media/ff_calendar_thisweek.json` | 各国本周事件：时间（带时区偏移）、影响等级、预期值、前值。第三方整理，只覆盖本周 | 1 小时（该站限速，失败后 10 分钟再试） |
| BLS 发布日程 | `www.bls.gov/schedule/news_release/bls.ics` | 非农（Employment Situation）、CPI、PPI、JOLTS、就业成本指数的官方发布时间，覆盖未来几个月；时间为美东时间 | 12 小时 |
| FOMC 日程 | 内置于 `events.js` 的 `FOMC` | 2026 年按美联储日历，2027 年为美联储 2025-09-05 公布的暂定日程，至 2028-01；声明为第二天美东 14:00。过期后页面提示需要补充 | — |
| BLS 公共 API | `api.bls.gov/publicAPI/v1`（填 `BLS_API_KEY` 用 v2） | 非农就业总人数（算月变化）、失业率、平均时薪、CPI / 核心 CPI（月率用季调、年率用未季调） | 12 小时；非农、CPI 公布后 1 小时内每 10 分钟查一次；存 `var/events/bls.json`，重启不重复查询（未注册每天 25 次） |
| 新闻 | Google 新闻 RSS 搜索（近 2 天，按主题和语言）、美联储新闻稿 `www.federalreserve.gov/feeds/press_all.xml`、`.env` 的 `NEWS_FEEDS` | 标题、链接、来源、时间；按标题去重，最多 60 条。黄金主题的搜索结果里，标题的“黄金”不是在说金价的（黄金焦段、黄金海岸…，`NOISE`）丢掉，返回里的 `dropped` 是丢了几条 | 每个 RSS 5 分钟 |

- 合并：Forex Factory 的条目作为主条目（有预期值）；BLS / 美联储日程与它同一次发布（同一组、美东同一天）时只标“已核对官方日程”，时间不一致时附上官方时间；Forex Factory 还没有的（下周以后）单独列出。
- 存储：拉到的日历按 id 合并存到 `var/events/calendar.json`（`EVENTS_DIR` 可改位置），同一来源同一时间段的旧条目被新数据替换（改期、取消的随之去掉）；保留最近 400 天，过去的事件随使用时间积累，页面在K线上标出。
- 返回：最近 8 天及以后的全部事件，更早的只返回高影响事件；每个来源的最后成功时间和错误（`sources`），页面据此显示覆盖情况。
- 时区：美国的发布时间按美东时间换算成 UTC（夏令时由 Node 的 Intl 处理），测试覆盖了美欧夏令时错开的那几周。
- 真机核对（2026-11-26）：本机运行时上表的来源都取到了，没设 `EVENTS_UA`。解析按各来源公开的格式编写并用样例测试（`tests/events.test.js`）；以后某个来源报错时看页面“事件”页顶部的来源状态，BLS 返回 403 时按 `.env.example` 设置 `EVENTS_UA`。

## CFTC 每周持仓（server/cftc.js）

美国商品期货交易委员会的持仓报告（Commitments of Traders，分类版、只含期货），公开数据，不需要密钥。

- 来源：`publicreporting.cftc.gov/resource/72hh-3qpy.json`（Socrata 接口），按合约代码取最近 110 期，只要报告日期、合约名、总未平仓、管理基金（Managed Money）的多和空。代理只访问这一个地址；`code` 只收 6 位数字或大写字母。
- 每一期是周二收盘时的持仓，通常周五下午（美东）公布，节假日那周会晚。
- 返回 `{ code, name, units, at, rows: [{ ts, oi, long, short }], err? }`，`ts` 是那一期的日期（UTC 零点），旧的在前。
- 缓存：存在 `var/cftc/<代码>.json`（`.env` 的 `CFTC_DIR` 可改位置），6 小时内不重取；取不到时回存着的并带 `err`，10 分钟后再试；一期都没有又取不到回 502。
- 页面在分析页“期货持仓”一块里用（SPEC 3.3.19）。真机核对（2026-11-27）：黄金 088691 取到 110 期，最新一期 11 月 17 日。

## 桌宠 Cirra 播报（server/cirra.js）

用户的桌宠 Cirra（仓库 cirra-deskpet）开着时在本机事件端口收 `POST /notify`；端口和每次启动生成的 token 写在 `~/.cirra/endpoint.json`（`.env` 的 `CIRRA_ENDPOINT_FILE` 可改，和 Cirra 用同一个变量名）。她故意不让网页直接调，所以页面的预警交给代理，由代理转给她。

- 发送：每次重读 endpoint 文件，带 `X-Cirra-Token`、`Content-Type: application/json` 发到 `http://127.0.0.1:<端口>/notify`，请求体 `{ text, emotion, source: "market", kind }`（text 压成一行、截到 200 字；不传 title）。401 时重读一次文件再试（她刚重启）；文件不在或连不上 = 她没开，回 `{ ok: false, reason: "Cirra 没开" }`，不报错。每分钟最多 8 条，超出的不发。
- `POST /api/cirra/notify`：必须带本机页面的 `Origin`（外站网页发不了：不回 CORS 头，预检过不去）、`Content-Type: application/json`、请求体 ≤ 4 KB；`kind` 为 `lv`（价位）/ `sc`（情景触发）/ `scx`（情景失效、到目标）/ `dn`（接近我的止损）/ `up`（接近我的止盈）/ `ev`（经济事件）/ `ml`（到了我画的线）/ `ck`、`cko`（开仓体检：有守则没守 / 都守住了）/ `test`（试一下），表情由代理按 kind 定，不收页面传来的表情。她没开时也回 200（`ok: false`）。
- 常驻预警（server/watch.js）：**默认不开**（2026-11-27 起）。这件事现在由 Cirra 的插件“MarketLens 行情”自己做，代理没开她也能看；两边都开会说两遍。不用那个插件时在 `.env` 写 `CIRRA_WATCH=gold`（或自己列品种）打开：页面关着时按页面同一套规则看价位和情景，每 5 分钟取一次；她没开时不取数；不读持仓。设计见 docs/CIRRA.md §9。
- 持仓看守（server/poswatch.js，2026-11-27）：页面关着时代理自己每分钟读一次持仓，把两件事交给她——价格离我的止损 / 止盈不到 0.5 个 ATR（按 1 小时图的 ATR，离开 1 个 ATR 后重新布防），新开了一笔时对照我的守则（只在开仓后 30 分钟内说）。判定和句子与页面共用（core/alertrules.js 的 `slCheck` / `slText`，core/rules.js 的 `checkRules` / `checkSay`），交出去的只有一句话，没有金额、数量、盈亏。要行情密钥和交易密钥都配了；只看 `CIRRA_POS` 里的品种（不填是黄金 GOLD，`off` 不看）。**说不说是它自己的两个开关**，存在 `var/poswatch.json`，在页面预警页的“页面关着也说”里勾，默认都不说；两样都没开、或她没开时不读持仓。重启不重复说；隔了 5 分钟以上没看成（代理或她关过）就重新建立基准，不补说。
- 入场条件看守（server/entrywatch.js，2026-12-29）：页面关着时每 5 分钟看黄金日线、4 小时、1 小时的条件单，三项凑齐时交给她说一声（`kind` 为 `en`），同一次触发只说一次。默认关，在“页面关着也说”里勾；存在 `var/entrywatch.json`（`CIRRA_ENTRY_FILE` 可改）。见 SPEC 3.3.25。
- `POST /api/cirra/prefs { sl, ck }` 或 `{ en }`：改持仓看守的两个开关、入场条件看守的开关，只改带来的那一组（同样只收本机页面的 JSON，≤ 256 字节），回 `{ ok, pos, ent }`。
- `GET /api/cirra/status`：对她的端口发一次 GET，她回 405（只收 POST）即在线；不带 token，不会让她说话。回的内容里 `watch` 是常驻预警看哪些，`pos` 是持仓看守的状态（`on`、`symbols`、`prefs`、`last` 它上一条交给她的话、`err`）。
- 她那边：要在 Cirra 的设置【扩展】里打开插件“MarketLens 行情”（cirra-plugins 的 `plugins/marketlens`），带 `source: "market"` 的话才有人接；**插件没开时她照样回 204、但不说**，代理和页面看不出区别（页面仍显示“已交给 Cirra”）。插件开着时，推来的话进她的通知模组，来源叫“行情”（免打扰、专注时段、全屏时先攒着，排着几条时合成一句，提醒方式可选说出来 / 只显示 / 只记录 / 关）。
- AI 分析：`POST /api/ai/analyze { prompt }`（≤ 64 KB、≤ 4 万字，本机页面的 JSON）转给她的 `POST /ask`（她用聊天的那个模型问一次、不带工具，回 `{ text, summary, writer }`，开头那句结论她自己念）。每天最多 `AI_DAILY` 次（默认 20，没问到模型的不算），同一份提问 15 分钟内回上次结果；她没有 `/ask` 时回明白的原因。**这个接口没有进 Cirra 的主线**（只在 cirra-deskpet 的分支 marketlens/ask 上），所以页面上的“让 Cirra 分析”默认收起，`.env` 写 `CIRRA_ASK=1` 才显示（`/api/cirra/status` 的 `ask`）；“复制分析包”不受影响。

## 本地K线存储

eToro 每次只返回最近 1000 根且不能往前翻页，所以代理把每次拉到的K线按时间合并存到 `var/candles/<instrumentId>/<interval>.json`（`var/` 不入 Git，可用 `ETORO_STORE_DIR` 改位置）。同一时间点以最新数据为准；写入先写临时文件再改名。`/api/etoro/candles` 返回合并后的完整序列（单次最多 5000 根），历史随使用时间增长。代理启动 1 分钟后及之后每 6 小时，把已存过的品种/周期再拉一遍，避免长时间不开页面时 15m（1000 根约 10 天）断档。
