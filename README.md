# Amazon.fr Buybox Watcher

按需查询 amazon.fr 产品的价格与 Buybox 归属:输入一组 ASIN,输出每个产品当前的
售价、划线价、卖家(Vendu par)、配送方(Expédié par),并自动判别履约类型 ——
Amazon 自营(Vendor)、第三方 FBA、还是卖家自发货(FBM)。

提供两种使用方式:

| 方式 | 适合 | 位置 |
|---|---|---|
| **Dust agent** | 对话式按需查询,无需本地环境 | [`dust/instruction.md`](dust/instruction.md) |
| **本地脚本** | 批量跑、要 CSV 输出、Dust 被反爬拦截时的备用 | [`local/scrape.py`](local/scrape.py) |

## 履约类型判别逻辑

两种方式共用同一套规则:

1. `Vendu par` 包含 "Amazon"(含 Amazon.fr、Amazon EU S.à r.l.)→ **AMZ 自营**
   - 例外:"Amazon Seconde main" 是官方二手,单独标记,不算自营新品
   - 辅助信号:真·Amazon 卖家名是纯文本;第三方卖家名带 `/sp?seller=` 链接
2. 第三方卖家 + `Expédié par Amazon` → **FBA**
3. 第三方卖家 + 卖家自己配送 → **FBM**
4. 页面无价格/无卖家 → **无 Buybox**(本身就是值得关注的信号)

注意:Buybox 会轮动,判别结果描述的是"此刻谁持有 Buybox",不代表该 ASIN 的
供货关系。要确认某 ASIN 是否有 Amazon 在售,需查看全部卖家列表(Dust 版支持
`查全部卖家 <ASIN>` 触发)。

## Dust 用法

1. 在 Dust 新建 agent,把 `dust/instruction.md` 中分隔线以下的内容粘贴到
   Instructions。
2. 工具勾选 **Web search & browse**,模型选旗舰档。
3. 对话里直接发 ASIN 即可,例如:`B0XXXXXXXX B0YYYYYYYY 查一下`。

设计要点(应对 Dust 单次运行时长限制):每轮最多处理 6 个 ASIN,多出的部分
自动排队,回复"继续"处理下一批;单 ASIN 只允许一次页面访问;被验证码拦截
最多重试一次即放弃,保证部分结果能交付。

## 本地脚本用法

```bash
cd local
python3 -m venv .venv
.venv/bin/pip install playwright
.venv/bin/playwright install chromium

# 直接传 ASIN
.venv/bin/python scrape.py B0XXXXXXXX B0YYYYYYYY

# 或从文件批量读
.venv/bin/python scrape.py --file asins.txt -o results.csv

# 先列出全部 38 个类目榜单及其 URL
.venv/bin/python scrape.py --list-categories

# 抓某个类目榜单前 30 名(排名+链接+价格+卖家),并附带卖家资料页信息
.venv/bin/python scrape.py --bestsellers "https://www.amazon.fr/gp/bestsellers/beauty/" \
    --top 30 --seller-details

# 子类目同样支持(URL 里带 node id),超过一页会自动翻页
.venv/bin/python scrape.py --bestsellers \
    "https://www.amazon.fr/gp/bestsellers/beauty/211038031/" --top 45

# 被风控时:显示浏览器窗口观察,并加大请求间隔
.venv/bin/python scrape.py --file asins.txt --headed --min-delay 6 --max-delay 12
```

功能说明:

- **配送地址**:启动时自动把会话的配送地址设为法国邮编(`--zip`,默认 75001)。
  不设的话非法国 IP 会话默认地址可能在国外,不可配送的商品会被隐藏 Buybox 价格。
- **榜单模式** `--bestsellers URL`:抓某个类目的排行榜,自动滚动加载 + 翻页,
  提取真实排名和 ASIN 后逐个抓产品页,`--top` 控制数量。
  - **必须指定类目 URL**。榜单首页(`/gp/bestsellers/`)是类目导航页,商品只在
    各类目轮播里、排名按类目重复 1–5,不是连续排行榜;脚本会识别并提示改用
    类目 URL,而不是返回一串假排名。
  - 父类目(`/bestsellers/beauty/`)和子类目(`/bestsellers/beauty/211038031/`)
    都支持。用 `--list-categories` 列出全部 38 个父类目的 URL;子类目 URL 可从
    类目页左侧导航栏复制。
  - 每页实际只渲染约 38 个条目(Amazon 侧行为,非满 50),所以 `--top` 大于 38
    时会自动翻页,最多翻 5 页。取到的数量少于请求时会明确提示。
  - 类目 URL 无效(node id 不存在、路径写错)时会明确报错,不会静默返回空。
- **卖家资料** `--seller-details`:对每个第三方卖家额外抓一次资料页
  (`/sp?seller=ID`),提取欧盟 DSA 要求公示的企业信息:公司名、经营类型、
  工商注册号、VAT 号、电话、邮箱、营业地址。同一卖家只抓一次;各字段以卖家
  实际公示为准,少数卖家只公示部分字段;Amazon 自营无资料页,相应列为空。

输出 CSV 字段:`rank, asin, title, price, list_price, sold_by, shipped_by,
fulfillment, availability, url, scraped_at, status, seller_id, seller_url,
business_name, business_type, reg_number, vat_number, phone, email, address`。

## 已知限制与升级路径

- 两种方式都是直接抓公开页面,Amazon 反爬较严,大批量(数千 ASIN)或高频率
  会被验证码拦截。脚本内置随机延迟,适合几十~几百个 ASIN 的量级。
- 需要更大规模或更高稳定性时,建议接入爬虫 API(Apify / Amazon Scraper API /
  Rainforest 等,按结构化 JSON 返回),Dust 侧改为挂 HTTP 工具,一次调用批量
  返回,时长限制随之消失。
- 仅抓取公开页面数据,请遵守目标网站的使用条款,控制请求频率。
