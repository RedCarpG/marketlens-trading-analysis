# MarketLens

个人行情观察与分析工具：K线占大半个页面，底部一行写着价格在哪（最近的支撑阻力、我的持仓、各周期方向、下一个事件），自上而下多周期分析（1M / 1w → 1d → 4h → 1h / 15m）、入场前的检查清单“条件单”（趋势、位置、K线信号各满足没有；只当清单，不是买卖信号）、关键价位与前高前低、价格行为情景、价格预警和条件凑齐时的提醒、交易记录与复盘（记下每笔入场时条件单满足几项）、规则回测，以及经济日历（非农、CPI、FOMC 等）、BLS 官方数据与新闻；预警可交给桌宠 Cirra 说出来（[docs/CIRRA.md](docs/CIRRA.md)）；当前分析可整理成分析包复制给 AI（[docs/AI.md](docs/AI.md)）。只读行情，不下单。

**在线演示：** https://redcarpg.github.io/marketlens-trading-analysis/
演示页使用模拟K线、模拟交易记录和公开的加密货币行情；规则的初步回测未发现可靠优势（见 docs/BACKTEST.md），不构成投资建议。

## 本地运行（含实时行情与个人交易记录）

1. 复制 `.env.example` 为 `.env`，填入行情数据服务的只读 API 密钥（不需要任何写权限；`.env` 不入 Git）。
2. 在 `server` 里执行一次 `npm install`
3. Windows 上双击根目录的“启动 MarketLens.cmd”：没开着就在后台启动，再用浏览器打开页面。别的系统在 `server` 里 `npm start`，再打开 http://127.0.0.1:8787/

本地代理只监听本机，只托管 `web/` 下的页面，密钥只保存在本机；说明见 [server/README.md](server/README.md)。不填密钥也能启动：黄金等品种自动改用 Yahoo 的免费行情（期货约晚 10 分钟），模拟数据、CSV 导入和经济日历与新闻照常可用；交易记录要密钥。经济日历与新闻需经本地代理获取，演示页上显示“未覆盖”。

- **数据源**：设置 → 数据源 按品种切换数据服务（需密钥的实时行情、免费的延迟行情、导入的长周期历史）。长周期历史用 `npm run import` 导入到本机。
- **回测**：分析面板“价格行为情景”标题的“回测”按钮（快捷键 B）用当前数据逐根回放规则，显示情景的盈亏、资金曲线和逐笔明细；命令行 `npm run backtest`、`npm run bt:compare`，方法与结论见 [docs/BACKTEST.md](docs/BACKTEST.md)。回测面板里还有一张关键价位统计（走到价位以后被挡回还是穿过去，和随便一条线比），事件页写着非农、CPI、FOMC 公布后过去一般动多少；命令行 `npm run study`。

## 目录

- `web/` 页面（KLineChart 9.8，放在 `web/vendor/`，普通脚本，无构建步骤）；`web/js/core/` 为纯计算，可在 Node 中测试；`web/js/data.js` 为数据源适配器，每个数据源一项；`web/js/live.js` 管实时连接的重连和补K线
- `server/` 本地代理（Node.js：行情与实时推送、交易记录、本地K线存储、经济日历与新闻）
- `tests/` `npm test`（Node 自带 node:test）
- `core/` 把 `web/js/core/` 打成 `marketlens-core` 包给别的程序用（[core/README.md](core/README.md)）；页面和代理直接用源码，不需要构建
- `tools/` 回测与导入历史数据的命令行；`autostart.ps1` 在 Windows 上打开、启停 MarketLens，也能设成登录后自己启动（见 server/README.md）
- `docs/SPEC.md` 规格与设计记录；`docs/CONT.md` 进度记录；`docs/ROADMAP.md` 路线图
