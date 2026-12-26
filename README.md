# argus-seo

**Argus** 是一个通用的 SEO / GEO 技术检查工具：**Node/TS Core + CLI + 轻量 React Web**。

- 通用能力放 `packages/core`
- 站点专属规则可通过插件按需加载（当前默认只跑通用规则，不加载站点插件）
- Agent 自迭代使用 CLI；人类可视化使用 Web 或后续桌面壳

## 结构

```text
packages/
  core/                通用 SEO/GEO 规则、抓取、解析、报告模型
  cli/                 argus CLI + 本地 Web 服务
plugins/
  yami/                示例站点插件（按域名 yami.com / yamibuy.com 生效；当前默认不加载）
web/                   React + Vite 轻量人类界面
```

## 安装

```bash
npm install
```

可选外部工具：
- `crawlie`：默认通过 `npx -y crawlie` 调用；可传 `--crawlie-bin` 指向本地二进制，或用 `--no-crawlie` 跳过
- `ego-browser` / ego lite：仅 `--browser` 浏览器复核时使用

## CLI

```bash
# 单页（默认使用 crawlie，只跑通用规则）
npm run cli -- check "https://www.yami.com/us/en/story/where-to-buy-korean-skincare"

# 不跑 crawlie，只跑内置规则（快）
npm run cli -- check "URL" --no-crawlie --format pretty

# 加浏览器复核与截图
npm run cli -- check "URL" --browser --format json

# 输出报告到目录
npm run cli -- check "URL" --out-dir ./out

# 批量 / sitemap
npm run cli -- batch --file urls.txt --out-dir ./out
npm run cli -- batch --sitemap "https://www.yami.com/Sitemap/US/en/yamibuy_sitemap_cms_1.xml.gz" --max-urls 20

# 规则清单（当前为通用规则）
npm run cli -- rules --format pretty

# 本地 Web 服务
npm run build:web
npm run serve -- --port 4317
```

CLI 支持 `--fail-on error|warn` 用于 CI。

### 分页验证

当分类页 / 品牌页 / 集合页的第一页原始 HTML 中发现 `?page=N` 分页链接时，工具会自动抓取第 2 页并验证：

- `P01` 分页器是否在原始 HTML 中输出真实链接
- `P02` 第 2 页是否 200、商品数 > 0、商品列表与第 1 页不同
- `P03` 第 2 页 Title / Meta Description / 唯一可见 H1
- `P04` 第 2 页 canonical 自引用且只保留 `page`
- `P05` 第 2 页 JSON-LD 是否可解析且带 `@context`

结果会同时写入 `report.md` 的「分页验证」表和 JSON 的 `pagination` 字段。

### 变种 URL 验证

除原始干净 URL 外，默认自动追加 11 个变种 URL 并对比验证：

- 跟踪参数：`utm`、`track`、`combined`
- 排序参数：`sort=price_asc`、`sort_by=3`
- 排序 + 跟踪组合：`sort+utm`、`sort+track`、`sort+combined`、`sort_by+utm`、`sort_by+track`、`sort_by+combined`

通用规则 `V01–V06` 验证：

- `V01` canonical 是否仍指向干净规范 URL，不带跟踪参数
- `V02` TDK（Title、Meta Description）与 H1 是否与干净 URL 一致
- `V03` meta robots 标签值是否与干净 URL 一致，未误加 noindex
- `V04` OG 标签（title/description/image/url）是否一致，`og:url` 不带跟踪参数
- `V05` JSON-LD 数量/类型是否一致，且不混入变种参数
- `V06` 分页页面在变种 URL 下是否仍输出 SSR 分页链接，第 2 页 canonical 是否只保留 `page`

结果会写入 `report.md` 的「变种 URL 验证」表和 JSON 的 `variants` 字段。可用 `--no-variants` 跳过。

### 外链复核

crawlie 报出的 `broken-link` 不会直接判为 ERROR：只有 `404` / `410` 或工具自行复核确认的链接才会报告为失效；Facebook、App Store 等对爬虫返回 400/403/超时的链接不会误报。

### crawlie 通用检查

crawlie 默认启用；CLI 用 `--no-crawlie` 跳过，Web 界面可取消勾选。

- Web 界面新增「crawlie 通用检查」面板：显示 Health/GEO/A11y/Agent 分数、AI 爬虫放行情况、crawlie 全量 issue 列表和原始 JSON 路径
- API 返回 `crawlieSummary`、`crawlieAgent`、`crawlieIssues`、`crawlieRawPath`
- CLI 使用 `--out-dir` 时默认保存 `<out-dir>/_crawlie_raw.json`；也可用 `--crawlie-raw <path>` 指定
- Web server 保存到 `out/crawlie/<slug>-<timestamp>.json`
- `report.json` 同时包含 crawlie 汇总、issue 列表和原始 JSON 路径

## 插件机制

**默认只跑通用规则，不加载任何站点插件。** 站点规则通过 `AuditPlugin` 接口按需加载：

```ts
export interface AuditPlugin {
  name: string;
  version?: string;
  domains?: string[];                     // 只在这些域名后缀下生效
  rules?: Record<string, RuleMeta>;
  evaluate: (ctx: RuleContext) => void;
}
```

示例插件位于 `plugins/yami/src/index.ts`（当前默认不加载），包含：

- `Y01` Story H1 占位
- `Y02` Story 自定义组件 SSR
- `Y04` `data-qa-itemcard` 商品卡片节点
- `Y05` 站内链接语言前缀
- `Y10` 分页 canonical
- `Y11` 筛选组合页 noindex
- `Y20` 集合页伪 Product
- `Y21` ItemList 图片绝对地址
- `Y22` ItemList URL 去掉 `track`
- `Y23` 免邮字段位置
- `Y40` 商品标题全角括号
- `Y43` RSC 载荷

未来接入其他站点，新增 `plugins/<site>` 并在 `packages/cli/src/index.ts` 与 `packages/cli/src/server.ts` 注册插件即可，不改 core。

## Web 界面

```bash
npm run build:web
npm run serve -- --port 4317
```

打开 `http://127.0.0.1:4317`。服务只绑定 localhost，API：

- `GET /api/health`
- `GET /api/rules`
- `POST /api/audits` `{ "url": "...", "browser": true, "crawlie": true }`

前端只调用 API，不包含规则逻辑。

## 验证

```bash
npm run typecheck
npm run build:web
```

## 开发文档

- `CLAUDE.md`：Claude Code 仓库工作指南
- `AGENTS.md`：其他兼容 AGENTS.md 的 Agent 使用的同内容版本（修改时两边同步）
