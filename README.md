# argus-seo

**Argus** 是一个通用 SEO 诊断工具：**原版 crawlie 负责采集与通用规则，Argus 在其上加一层中文诊断层**，输出结论先行的诊断报告。

- 引擎：`crawlie`（`crawlie audit --format json`），不 fork、不改源码
- 诊断层：`packages/core/src/diagnosis.ts`，把 crawlie 的 JSON 变成中文报告：**结论 → 需要关注 → 已通过 → 折叠的低优先提示**
- 入口：CLI（Agent / CI 用）、本地 Web（人看）
- 变种 URL 不自动展开：要检查带 utm / track / sort 的页面，直接把完整 URL 粘进来；一次看多个就传多个 URL

## 结构

```text
packages/
  core/src/
    crawlie.ts     调用 crawlie CLI
    diagnosis.ts   诊断层：规则策略、中文说明、按根因合并、报告输出
    types.ts
  cli/src/         argus CLI + 本地 Hono Web 服务
web/               React + Vite 轻量界面
```

## 安装

```bash
npm install
```

需要 Node.js 20+。`crawlie` 默认通过 `npx -y crawlie` 调用；也可用 `--crawlie-bin` 指定本地二进制。

## CLI

```bash
# 单页诊断
npm run cli -- check "https://www.yami.com/us/en/collections/k-beauty"

# 输出报告到目录（report.md / report.csv / report.json + _crawlie_raw.json）
npm run cli -- check "URL" --out-dir ./out

# 其他格式：markdown（默认）| json | csv | pretty
npm run cli -- check "URL" --format json

# 批量 / sitemap
npm run cli -- batch --file urls.txt --out-dir ./out
npm run cli -- batch --sitemap "https://www.yami.com/Sitemap/US/en/yamibuy_sitemap_cms_1.xml.gz" --max-urls 20

# 查看诊断层规则策略（哪些折叠、哪些有中文说明）
npm run cli -- rules --format pretty

# 本地 Web 服务
npm run build:web
npm run serve -- --port 4317
```

CLI 支持 `--fail-on error|warn` 用于 CI。

## 诊断层规则策略

- **主报告**：结论 → 需要关注（每条：问题、证据、怎么改）→ 已通过
- **折叠不展示**：安全响应头、图片 alt/尺寸、通用 GEO/Agent 建议、可读性、性能提示、URL 细节等，列表见 `MUTED_RULES`
- **外链复核**：`broken-link` 二次请求，只把确认 404/410/5xx 的报出来；抓取失败按网络/反爬忽略
- **软 404 合并**：`noindex` + canonical 指向别处 + 无 H1 / Title 极短 → 一条「疑似软 404」
- **结构化数据推荐字段**按类型合并为一条，不平铺 100+ 条
- 规则中文说明在 `RULE_ZH`，未收录的规则回退到 crawlie 英文标题

## 当前不覆盖（后续按需补）

- JSON-LD 字段级校验（`@context`、track 参数、offers url 等）
- 第 2 页分页检查
- 商品卡片 SSR（`data-qa-itemcard`）
- 移动 / PC UA 分流

crawlie 的 157 条规则可以用 `crawlie explain` 查看。

## Web 界面

```bash
npm run build:web
npm run serve -- --port 4317
```

打开 `http://127.0.0.1:4317`。服务只绑定 localhost，API：

- `GET /api/health`
- `GET /api/rules`
- `POST /api/audits` `{ "url": "..." }`

前端只调用 API，不包含规则逻辑。

## 验证

```bash
npm run typecheck
npm run build:web
```

## 开发文档

- `CLAUDE.md`：Claude Code 仓库工作指南
- `AGENTS.md`：其他兼容 AGENTS.md 的 Agent 使用的同内容版本（修改时两边同步）
