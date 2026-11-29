/* 黄金大事记（数据）：近 5 年周线、月线级别转折附近的大事。页面在图上转折处画标记、事件页列清单时用（web/js/chron.js）。
   每条：d 日期（UTC，YYYY-MM-DD），e 结束日期（一段时间才有），t 一行标题，s 当时的说法（不超过 40 字），
   src 来源 [{ n 名字, u 链接 }]（优先一手：美联储、FDIC、白宫、世界黄金协会；其次是转载路透 / 彭博的报道）。
   写法：只写当时发生了什么、当时的报道怎么说；不写“因为”“导致”“所以涨 / 跌”。这些不是原因，也不能用来猜下一次。
   核对到什么程度（checked 那天，如实写）：这里列的每个来源链接都请求到了 200、读过正文；标题和说法里的每个数字都在其中某一页上找得到。
   第一版有 14 个链接被对方挡住（CNBC、彭博、Mining Weekly、Investing.com、Gulf Business、Virginia Business、Axios、Dawn、ABC News），
   没法读，都拿掉了，换成打得开的；和页面对不上的说法改成了页面上写的（改了哪些见 SPEC 3.3.21）。
   再查一遍：CHRON_LINKS=1 node --test tests/chron.test.js（逐个请求；被网站挡住的 401 / 403 和真打不开的分开列）。
   加条目的规矩：先打开当时的报道或官方公告再写，打不开的不收；数字照页面写，写明盘中还是收盘、现货还是期货。 */
const CHRON = {
  gold: {
    name: '黄金大事记',
    checked: '2026-11-29',
    from: '2021-12-01',
    items: [
      {
        d: '2022-02-24',
        t: '俄罗斯全面进攻乌克兰',
        s: '盘中最多涨 3.4% 到 1974.34 美元，2020 年 9 月以来最高。',
        src: [
          {
            n: 'Business Standard（路透）',
            u: 'https://www.business-standard.com/article/international/gold-prices-jump-over-2-as-russian-troops-attack-ukraine-122022400396_1.html',
          },
          {
            n: 'Business Standard',
            u: 'https://www.business-standard.com/article/international/gold-glitters-at-highest-since-2020-amid-russia-ukraine-crisis-122022500067_1.html',
          },
        ],
      },
      {
        d: '2022-03-08',
        t: '金价逼近 2020 年的历史高点',
        s: '现货金涨 3.5% 到 2068.07，逼近 2020 年高点 2072.50。',
        src: [
          {
            n: 'Mining.com',
            u: 'https://www.mining.com/?p=1085292',
          },
        ],
      },
      {
        d: '2022-03-16',
        t: '美联储开始加息（到 0.25%–0.5%）',
        s: '预测中位数：年底利率 1.9%，上一次（12 月）的预测是 0.9%。',
        src: [
          {
            n: '美联储声明',
            u: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20220316a.htm',
          },
          {
            n: '美联储预测',
            u: 'https://www.federalreserve.gov/monetarypolicy/fomcprojtable20220316.htm',
          },
        ],
      },
      {
        d: '2022-09-28',
        t: '金价跌到 2020 年 4 月以来最低',
        s: '路透：美元创二十年新高、美债收益率走高，现货金约 1620 美元。',
        src: [
          {
            n: 'Business Standard（路透）',
            u: 'https://www.business-standard.com/article/markets/gold-slides-to-lowest-since-april-2020-as-us-dollar-yields-climb-122092800707_1.html',
          },
        ],
      },
      {
        d: '2022-11-10',
        t: '美国 10 月 CPI 同比 7.7%，低于预期的 7.9%',
        s: '美盘午间期金涨 38.60 美元到 1737.90；美元指数和美债收益率大跌。',
        src: [
          {
            n: 'Kitco',
            u: 'https://www.kitco.com/news/article/2022-11-10/gold-prices-jump-1-us-cpi-rises-77-year-october',
          },
          {
            n: 'Kitco',
            u: 'https://www.kitco.com/news/article/2022-11-10/gold-sharply-usdx-us-bond-yields-plummet-after-cooler-cpi',
          },
        ],
      },
      {
        d: '2023-01-31',
        t: '世界黄金协会：2022 年各国央行购金 1136 吨',
        s: '协会称这是 1950 年有记录以来最多的一年（2 月 7 日修订后的说法）。',
        src: [
          {
            n: '世界黄金协会',
            u: 'https://www.gold.org/goldhub/research/gold-demand-trends/gold-demand-trends-full-year-2022/central-banks',
          },
        ],
      },
      {
        d: '2023-03-10',
        t: '硅谷银行被关闭，FDIC 接管',
        s: '总资产约 2090 亿美元；3 月 13 日公告：全部存款受保护。',
        src: [
          {
            n: 'FDIC 公告',
            u: 'https://www.fdic.gov/news/press-releases/2023/pr23016.html',
          },
          {
            n: 'FDIC 公告（3 月 13 日）',
            u: 'https://www.fdic.gov/news/press-releases/2023/pr23019.html',
          },
        ],
      },
      {
        d: '2023-05-04',
        t: '金价盘中到 2072 美元，离 2020 年的历史高点不到 1 美元',
        s: '路透：银行业担忧加深，黄金逼近历史高点。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2023-05-04/precious-gold-flirts-all-time-highs-banking-concerns-deepen',
          },
          {
            n: 'Business Day（路透）',
            u: 'https://www.businessday.co.za/bd/markets/2023-05-04-gold-lingers-near-record-high-as-fed-hints-at-rate-hike-pause/',
          },
        ],
      },
      {
        d: '2023-07-26',
        t: '美联储加息到 5.25%–5.5%',
        s: '此后利率一直停在这里，到 2024 年 9 月才动。',
        src: [
          {
            n: '美联储声明',
            u: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20230726a.htm',
          },
          {
            n: '美联储 2023 年报',
            u: 'https://www.federalreserve.gov/publications/2023-ar-monetary-policy.htm',
          },
          {
            n: '美联储声明（2024 年 9 月）',
            u: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20240918a.htm',
          },
        ],
      },
      {
        d: '2023-10-07',
        t: '哈马斯袭击以色列',
        s: '袭击前金价在七个月低点附近；到 10 月 18 日涨了约 6%。',
        src: [
          {
            n: 'InvestmentNews（彭博）',
            u: 'https://www.investmentnews.com/ria-news/gold-at-four-week-high-as-investors-seek-havens/244617',
          },
          {
            n: 'Mining.com（彭博）',
            u: 'https://www.mining.com/web/gold-price-jumps-past-2000-as-israel-hamas-clash-raises-haven-allure/',
          },
        ],
      },
      {
        d: '2023-12-04',
        t: '金价盘中创历史新高（2135.39 美元），当天回落',
        s: 'Mining.com：亚洲时段急涨 3% 以上，纽约午间已回落 2.2%。',
        src: [
          {
            n: 'Mining.com',
            u: 'https://www.mining.com/gold-price-retreats-from-record-as-aggressive-fed-pivot-bets-cool-off/',
          },
          {
            n: 'Metrobank（路透）',
            u: 'https://wealthinsights.metrobank.com.ph/reuters/precious-gold-retreats-from-record-peak-on-tempered-outlook-for-fed-rate-cuts',
          },
        ],
      },
      {
        d: '2023-12-13',
        t: '美联储按兵不动，预测指向 2024 年降息',
        s: '利率不变；预测中位数 2024 年底 4.6%，9 月时的预测是 5.1%。',
        src: [
          {
            n: '美联储声明',
            u: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20231213a.htm',
          },
          {
            n: '美联储预测',
            u: 'https://www.federalreserve.gov/monetarypolicy/fomcprojtabl20231213.htm',
          },
        ],
      },
      {
        d: '2024-04-12',
        t: '金价盘中到 2431.29 美元的新高',
        s: '路透：中东紧张推升避险买盘；伊朗次日夜间袭击以色列。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2024-04-12/gold-races-past-2400oz-middle-east-tensions-spur-safe-haven-rush',
          },
          {
            n: 'Business Standard（路透）',
            u: 'https://www.business-standard.com/markets/commodities/gold-consolidates-after-hitting-record-high-on-west-asia-tensions-124041500584_1.html',
          },
        ],
      },
      {
        d: '2024-06-07',
        t: '中国央行 5 月没有增持黄金，结束连续 18 个月买入',
        s: '路透：金价当天跌近 2%；美国非农在当天稍后公布。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2024-06-07/gold-prices-dip-china-central-bank-holds-buying',
          },
        ],
      },
      {
        d: '2024-09-18',
        t: '美联储降息 50 个基点（到 4.75%–5%）',
        s: '鲍曼反对，主张只降 25 个基点（到 5%–5.25%）。',
        src: [
          {
            n: '美联储声明',
            u: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20240918a.htm',
          },
          {
            n: '鲍曼的声明',
            u: 'https://www.federalreserve.gov/newsevents/speech/bowman20240920a.htm',
          },
        ],
      },
      {
        d: '2024-10-31',
        e: '2024-11-06',
        t: '金价创 2790.15 美元新高，美国大选后回落',
        s: '路透 11 月 6 日：特朗普胜选，美元到四个月高点，金价回落。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2024-11-06/gold-retreats-dollar-surges-trump-victory-eyes-fed',
          },
        ],
      },
      {
        d: '2025-03-14',
        t: '现货金第一次站上 3000 美元',
        s: '路透：关税战带来的不确定里，资金涌入避险资产；盘中最高 3004.86。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2025-03-14/gold-pops-above-3000oz-first-time-historic-safe-haven-rally',
          },
        ],
      },
      {
        d: '2025-04-02',
        t: '美国宣布“对等关税”',
        s: '第 14257 号行政令：对所有贸易伙伴的进口加征关税，10% 起。',
        src: [
          {
            n: '白宫',
            u: 'https://www.whitehouse.gov/presidential-actions/2025/04/regulating-imports-with-a-reciprocal-tariff-to-rectify-trade-practices-that-contribute-to-large-and-persistent-annual-united-states-goods-trade-deficits/',
          },
          {
            n: '联邦公报',
            u: 'https://www.govinfo.gov/content/pkg/FR-2025-04-07/html/2025-06063.htm',
          },
        ],
      },
      {
        d: '2025-04-22',
        t: '金价盘中触及 3500.05 美元后回落',
        s: '路透：特朗普抨击鲍威尔引发避险；次日他改口，金价再跌。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2025-04-22/gold-touches-3500oz-amid-trumps-attacks-powell',
          },
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2025-04-23/gold-slips-trump-backs-threats-fire-fed-chair-lifts-tariff-hopes',
          },
        ],
      },
      {
        d: '2025-05-12',
        t: '中美日内瓦会谈后宣布互降关税 90 天',
        s: '路透：现货金跌 3.1% 到 3223.57 美元，5 月 1 日以来最低。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2025-05-12/gold-slides-3-us-china-agree-slash-reciprocal-tariffs',
          },
          {
            n: 'Mining.com',
            u: 'https://www.mining.com/gold-price-plummets-nearly-3-on-us-china-trade-truce/',
          },
        ],
      },
      {
        d: '2025-06-13',
        t: '以色列空袭伊朗',
        s: '路透：资金涌向避险资产，金价到近两个月高点。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2025-06-13/gold-advances-israel-iran-escalation-fuels-safe-haven-bids',
          },
          {
            n: 'The Star（路透）',
            u: 'https://www.thestar.com.my/business/business-news/2025/06/13/gold-hits-nearly-two-month-high-as-middle-east-tensions-spur-safe-haven-demand',
          },
        ],
      },
      {
        d: '2025-10-08',
        t: '现货金第一次站上 4000 美元',
        s: '路透标题：史诗般的避险潮里，黄金冲过 4000 美元。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2025-10-08/gold-zooms-past-4000-first-time-historic-flight-safety',
          },
          {
            n: 'RTE',
            u: 'https://www.rte.ie/news/business/2025/1008/1537404-gold-breaks-4-000-milestone-for-first-time-in-record-run',
          },
        ],
      },
      {
        d: '2025-10-21',
        t: '金价单日跌 5% 以上，前一天刚创 4381.21 美元的新高',
        s: '现货跌 5.5%，期货跌 5.7%，后者是 2013 年 6 月以来最大。',
        src: [
          {
            n: 'InvestmentNews',
            u: 'https://www.investmentnews.com/alternatives/gold-silver-post-steepest-declines-in-years-as-rally-stalls/262658',
          },
        ],
      },
      {
        d: '2026-01-26',
        t: '金价站上 5000 美元，创新高',
        s: '路透标题：避险买盘涌入，黄金冲过 5000 美元创新高。',
        src: [
          {
            n: 'Metrobank（路透）',
            u: 'https://wealthinsights.metrobank.com.ph/news/precious-gold-rushes-past-5000-to-record-high-on-safe-haven-rush',
          },
        ],
      },
      {
        d: '2026-01-29',
        e: '2026-01-30',
        t: '金价盘中到 5594.82 美元的新高，次日大跌',
        s: '30 日特朗普提名沃什任美联储主席，金银当天大跌。',
        src: [
          {
            n: 'Kitco（路透）',
            u: 'https://www.kitco.com/news/off-the-wire/2026-01-29/gold-nears-5600-safe-haven-rush-intensifies-silver-blazes-past-120',
          },
          {
            n: 'Kitco',
            u: 'https://www.kitco.com/news/article/2026-01-30/price-meltdowns-gold-silver-after-trumps-fed-chair-pick',
          },
        ],
      },
      {
        d: '2026-02-28',
        e: '2026-03-01',
        t: '美国和以色列空袭伊朗（那个周末）',
        s: '开始在周六还是周日，各家写法不一；3 月 2 日金价盘中涨约 2%。',
        src: [
          {
            n: 'Profit（路透）',
            u: 'https://profit.pakistantoday.com.pk/2026/03/02/gold-climbs-2-as-us-israel-strikes-on-iran-raise-regional-temperature',
          },
          {
            n: 'The National',
            u: 'https://www.thenationalnews.com/business/markets/2026/03/02/gold-rallies-as-investors-hedge-bets-amid-anxiety-over-iran-conflict',
          },
          {
            n: 'Nation Thailand',
            u: 'https://www.nationthailand.com/business/trading-investment/40063173',
          },
        ],
      },
      {
        d: '2026-03-23',
        t: '金价跌超 5%，到年内最低',
        s: '路透：前一周是约 43 年来最差的一周，市场在押加息。',
        src: [
          {
            n: 'Profit（路透）',
            u: 'https://profit.pakistantoday.com.pk/2026/03/23/gold-at-its-weakest-level-this-year-drops-5-on-rate-hike-bets',
          },
          {
            n: '世界黄金协会周报',
            u: 'https://www.gold.org/goldhub/gold-focus/2026/03/weekly-markets-monitor-testing-golds-resolve',
          },
        ],
      },
      {
        d: '2026-04-07',
        t: '美国和伊朗同意停火两周',
        s: 'Kitco：现货金涨 2% 多到 4809.20；彭博：盘中最多涨 3.1%。',
        src: [
          {
            n: 'Kitco',
            u: 'https://www.kitco.com/news/article/2026-04-07/gold-prices-jump-2-markets-react-us-iran-ceasefire-deal',
          },
          {
            n: 'Mining.com（彭博）',
            u: 'https://www.mining.com/web/gold-price-climbs-after-trump-agrees-to-two-week-ceasefire-in-iran/',
          },
        ],
      },
      {
        d: '2026-09-16',
        t: '美联储加息 25 个基点（到 3.75%–4%）',
        s: '12 比 0 通过；多数与会者认为年底前还要再加一次。',
        src: [
          {
            n: '美联储声明',
            u: 'https://www.federalreserve.gov/newsevents/pressreleases/monetary20260916a.htm',
          },
          {
            n: '美联储会议纪要',
            u: 'https://www.federalreserve.gov/monetarypolicy/fomcminutes20260916.htm',
          },
        ],
      },
      {
        d: '2026-11-10',
        e: '2026-11-12',
        t: '金价跌破 4000 美元',
        s: '12 日跌约 3%、连跌第三天，盘中到 2025 年 10 月 3 日以来最低。',
        src: [
          {
            n: 'Kitco',
            u: 'https://www.kitco.com/news/article/2026-11-11/gold-prices-fall-below-4000-analysts-warn-further-losses-toward-3900',
          },
          {
            n: 'Nation Thailand',
            u: 'https://www.nationthailand.com/business/40073439',
          },
        ],
      },
    ],
  },
};
