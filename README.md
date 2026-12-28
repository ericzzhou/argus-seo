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
    crawlie.ts     调用 crawlie CLI（audit / crawl）
    diagnosis.ts   诊断层：规则策略、中文说明、按根因合并、报告输出
    jsonld.ts      JSON-LD 字段级检查
    ssr.ts         正文 SSR 检查（原始 HTML vs 渲染后词数）
    reports.ts     报告存储与前后对比
    types.ts
  cli/src/         argus CLI + 本地 Hono Web 服务
web/               React + Vite + Mantine 界面
desktop/           Electron 桌面客户端（main / preload / 打包与自动更新）
```

## 安装

```bash
npm install
```

需要 Node.js 20+。`crawlie` 默认通过 `npx -y crawlie` 调用；也可用 `--crawlie-bin` 指定本地二进制。正文 SSR 检查使用本机 `ego-browser`（ego lite），未安装时该检查自动跳过。

页面检查默认 UA 为 `crawlie (+https://crawlie.dev)`；CLI 用 `--user-agent`、Web 在「设置」或「高级选项」里修改。设置自定义 UA 后，主抓取、失效链接复核和 JSON-LD 抓取统一使用该 UA（单页/列表模式通过 `crawlie crawl --max-pages 1 --no-sitemap --config` 模拟单页检查以传入 UA）。

## 开发 / 启动

```bash
# 一条命令同时启动后端 API（4317）和 Vite 前端（5173），带热更新
npm run dev

# 只启动后端 API
npm run dev:api

# 生产模式：构建前端后由单个进程同时提供页面和 API
npm run build:web
npm run serve -- --port 4317
```

`npm run dev` 会同时起两个进程并统一输出日志：API 在 `127.0.0.1:4317`（`tsx watch`，改后端代码自动重启），Vite 在 `5173`（`/api` 代理到 4317）；如果 4317 已有服务在跑会自动跳过后端。`npm run dev:web` 是 `npm run dev` 的别名。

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

# 整站爬取（crawlie crawl）
npm run cli -- crawl "https://www.yami.com/us/en/collections/k-beauty" --max-pages 50 --max-depth 4 --out-dir ./out

# 查看诊断层规则策略（哪些折叠、哪些有中文说明）
npm run cli -- rules --format pretty

# 本地 Web 服务
npm run build:web
npm run serve -- --port 4317
```

CLI 支持 `--fail-on error|warn` 用于 CI。

## 诊断层规则策略

- **主报告**：结论 → 需要关注（每条：问题、证据、怎么改）→ 已通过
- **结论口径**：有阻断问题 → 需要修复；有警告 → 有建议；只有「建议」级提示 → 通过（附可选提示），计入「通过」页面数
- **折叠不展示**：安全响应头、图片 alt/尺寸、通用 GEO/Agent 建议、可读性、性能提示、URL 细节等，列表见 `MUTED_RULES`
- **外链复核**：`broken-link` 二次请求，只把确认 404/410/5xx 的报出来；抓取失败按网络/反爬忽略
- **软 404 合并**：`noindex` + canonical 指向别处 + 无 H1 / Title 极短 → 一条「疑似软 404」
- **canonical / robots 规则**：canonical 用参数白名单，只保留 `page`（且 `page>=2`），其余跟踪/筛选/排序参数全部剥离，`page=1` 及无 `page` 的页面指回无参主页面；不符合白名单报警告。全站统一不设 `noindex`，出现 `noindex` 报警告（参数变种页靠 canonical 收拢权重）
- **结构化数据推荐字段**按类型合并为一条，不平铺 100+ 条
- **JSON-LD 字段级检查**：对含 JSON-LD 的页面额外抓一次原始 HTML，检查「图片/logo 不是绝对 https 地址」「URL 带 `track` / `utm_*` / `sort` 等参数」「独立 block 缺 `@context`」三类问题
- **正文 SSR 检查**：用本机 ego-browser 渲染页面并等正文稳定，对比原始 HTML 与渲染后的正文词数；渲染后多 ≥150 词且 ≥1.5 倍判为「正文依赖 JavaScript 渲染」（阻断问题）
- 规则中文说明在 `RULE_ZH`，未收录的规则回退到 crawlie 英文标题

## 当前不覆盖（后续按需补）

- JSON-LD 其余字段级校验（如 offers 内部字段）
- 第 2 页分页检查
- 商品卡片 SSR（`data-qa-itemcard`）
- 移动 / PC UA 分流

crawlie 的 157 条规则可以用 `crawlie explain` 查看。

## Web 界面

界面参考 crawlie 桌面 App 的结构，全中文：

- 左侧栏：新建检查 / 历史报告 / 设置（可收起）
- 新建检查：单页 / URL 列表 / 整站爬取三种模式；高级选项（User-Agent、AI 爬虫探测；整站模式下有最大页面数、最大深度、渲染 JS、检查外链）
- 结果页：概览 / 问题 / 页面 三个 Tab
  - 概览：结论统计、需要关注的问题（按根因合并）、逐页结论
  - 问题：按级别筛选 + 搜索，按问题聚合，展示证据和修法
  - 页面：页面表 + 单页详情（Title / Meta / H1 / canonical / robots / 字数 / 结构化数据 / 问题 / 已通过 / 折叠提示）
  - 支持导出 MD / CSV / JSON
- 历史报告：每次诊断自动保存到 `out/reports/`，可回看、删除、选两份对比（已修复 / 新增 / 未变）
- 设置：深色模式、默认检查选项（User-Agent、AI 爬虫探测、整站默认参数，保存在浏览器 localStorage）

```bash
npm run build:web
npm run serve -- --port 4317
```

打开 `http://127.0.0.1:4317`；开发时直接 `npm run dev`，打开 Vite 输出的地址（默认 `http://localhost:5173`）。服务只绑定 localhost，API：

- `GET /api/health`
- `GET /api/rules`
- `POST /api/audits` `{ "urls": ["..."], "mode": "audit" | "crawl", "probeBots"?, "maxPages"?, "maxDepth"?, "render"?, "checkExternal"? }` → 诊断报告（自动保存，带 `id`）
- `GET /api/reports` → 历史报告列表
- `GET /api/reports/:id` → 某份报告
- `GET /api/reports/:id/export?format=md|csv|json` → 下载报告
- `GET /api/reports/diff?from=<id>&to=<id>` → 两份报告对比
- `DELETE /api/reports/:id` → 删除报告

前端只调用 API，不包含规则逻辑。

## 桌面客户端（Electron）

打包成可分发的桌面应用，内置 Web 前端、本地 API 服务和 `crawlie` 二进制；正文 SSR 检查用 Electron 内置隐藏窗口渲染，不依赖 ego-browser。

```bash
# 本地开发运行（先构建 web + 主进程 bundle，再起 Electron）
npm run desktop:dev

# 打包当前平台安装包，产物在 desktop/release/
# macOS 生成 Argus-<version>-<arch>.dmg、Argus-<version>-<arch>.zip、latest-mac.yml
npm run desktop:dist

# 打包并发布到 GitHub Releases（需要 GH_TOKEN）
GH_TOKEN=... npm run desktop:publish
```

桌面端数据目录（历史报告、crawlie 原始 JSON）：
- macOS：`~/Library/Application Support/argus-seo/{reports,crawlie}`
- Windows：`%APPDATA%/argus-seo/{reports,crawlie}`

### macOS 首次安装与打开（未签名版）

当前发布的 macOS 包没有 Apple Developer ID 签名和公证。适用于**从 GitHub Release 用浏览器下载 dmg、拖进「应用程序」后首次打开**的场景：

1. 打开 `Argus-<version>-arm64.dmg`，把 `Argus` 拖进「应用程序」
2. 首次打开若提示「**Argus.app 已损坏，无法打开。你应该将它移到废纸篓。**」，在终端执行：

```bash
xattr -cr /Applications/Argus.app
```

3. 重新打开“应用程序”里的 Argus 即可

说明：
- 原因：浏览器会给下载的文件写入 `com.apple.quarantine` 隔离属性；未签名应用带隔离属性时会被 macOS Gatekeeper 拦截并报“已损坏”（应用本身没坏）
- 命令中的 `/Applications/Argus.app` 是安装路径，如果 App 放在了别处（或改了名字），换成对应路径
- 只需要在**首次从浏览器安装**（或手动从浏览器下载新版 dmg 覆盖安装）后执行一次；应用内「检查更新」自动下载的 dmg 不带隔离属性，按提示覆盖即可，通常不需要再执行
- 仅 macOS 未签名版本需要；如果后续配置了 Apple Developer ID 签名与公证，用户可直接打开，无需执行此命令

### 图标与 GitHub Actions 自动打包

- 应用图标在 `desktop/resources/`：`icon.svg`（源文件）、`icon.png`（1024）、`icon.icns`、`icon.ico`；修改 `icon.svg` 后用 `node_modules/.bin/electron desktop/scripts/render-icon.cjs --no-sandbox --disable-gpu` 重新生成 PNG，再用 `sips` + `iconutil` 生成 icns
- `.github/workflows/desktop-release.yml`：推送 `v*` tag（或手动触发 workflow_dispatch，手动触发只构建不发布）时，GitHub Actions 在 macOS / Windows / Linux 上自动打包，并把全部产物（含 `latest*.yml`）发布到当前仓库（`ericzzhou/argus-seo`，Public）的 GitHub Release
- 发版流程：改根 `package.json` 的 `version` → 提交并推 tag `v<version>`（如 `git tag v0.2.1 && git push origin v0.2.1`）→ Actions 自动构建并发布 Release
- 在 Actions 里配置 `CSC_LINK` / `CSC_KEY_PASSWORD` secrets 后 macOS 会自动签名

### macOS 签名与公证

需要 Apple Developer Program 账号（$99/年）申请 **Developer ID Application** 证书；没有证书时构建仍然成功，但从浏览器下载后首次打开会被 Gatekeeper 提示「已损坏，无法打开」，需在终端执行 `xattr -cr /Applications/Argus.app` 清除隔离属性（右键 → 打开在较新 macOS 上不适用），且自动覆盖更新不可用。

1. 生成 CSR：钥匙串访问 → 证书助理 → 从证书颁发机构请求证书… → 选「存储到磁盘」
2. 申请证书：登录 [developer.apple.com](https://developer.apple.com/account) → Certificates → + → **Developer ID Application** → 上传 CSR → 下载 `.cer` 并双击导入钥匙串
3. 导出 p12：钥匙串「我的证书」找到 `Developer ID Application: xxx (TEAMID)` → 右键导出 → 保存为 `cert.p12`（设置密码）
4. 转 base64：`base64 -i cert.p12 | pbcopy`
5. 在 GitHub 仓库 Settings → Secrets and variables → Actions 添加：
   - `CSC_LINK`：`cert.p12` 的 base64
   - `CSC_KEY_PASSWORD`：p12 密码
   - 公证二选一：
     - 简单：`APPLE_ID`（Apple ID 邮箱）、`APPLE_APP_SPECIFIC_PASSWORD`（[appleid.apple.com](https://appleid.apple.com) 生成的 App 专用密码）、`APPLE_TEAM_ID`
     - 推荐：`APPLE_API_KEY`（App Store Connect API 密钥 `.p8` 的 base64）、`APPLE_API_KEY_ID`、`APPLE_API_ISSUER`
6. 推一个 tag 重新构建；GitHub Actions 会签名并公证，用户下载后可直接打开，macOS 自动更新即可生效
7. 验证：`spctl -a -vv Argus.app` 应显示 `accepted` 且 `source=Notarized Developer ID`；`codesign --verify --deep --strict --verbose=2 Argus.app`

本地手动签名打包示例：

```bash
CSC_LINK=cert.p12 CSC_KEY_PASSWORD=xxx \
APPLE_ID=you@example.com APPLE_APP_SPECIFIC_PASSWORD=xxxx APPLE_TEAM_ID=XXXXXXXXXX \
npm run desktop:dist
```

### 自动更新

- 应用启动约 3 秒后、之后每 6 小时检查一次 GitHub Releases（`ericzzhou/argus-seo`），也可在「设置 → 检查更新」手动触发
- 发现新版本会自动后台下载：页面顶部横幅显示下载进度；下载完成后弹窗 + 顶部横幅提示「立即重启更新」
- 更新机制基于 `electron-updater` + GitHub Releases，依赖 electron-builder 生成的 `latest-mac.yml`（macOS）和 `Argus-<version>-<arch>.zip`
- 发新版本步骤：改根 `package.json` 的 `version` → 重新打包 → 在 GitHub 创建 Release，把 `Argus-<version>-<arch>.zip`、`.dmg`、`latest-mac.yml` 作为 Release assets 上传（或直接用 `npm run desktop:publish` 自动上传）
- **macOS 注意**：
  - 有 Developer ID 签名时使用 `electron-updater`（Squirrel）自动下载并重启更新
  - 未签名（没有 Apple Developer Program 账号）时，macOS 自动切到兜底更新：查 GitHub 最新 Release → 下载 dmg 到「下载」目录 → 弹窗/横幅提示「打开安装包」，用户把 Argus 拖进「应用程序」覆盖即可；首次打开未签名应用若提示「已损坏」，执行 `xattr -cr /Applications/Argus.app`（从 App 内更新的 dmg 由程序直接下载，通常不带隔离属性）
- **仓库必须 Public**：客户端检查更新走 GitHub Releases API / 下载 Release 资产，私有仓库未授权会返回 404；`ericzzhou/argus-seo` 已公开
- Windows/Linux 的 electron-builder 配置已写好（`win` / `linux` target），需在对应平台打包

## 验证

```bash
npm run typecheck
npm run build:web
```

## 开发文档

- `CLAUDE.md`：Claude Code 仓库工作指南
- `AGENTS.md`：其他兼容 AGENTS.md 的 Agent 使用的同内容版本（修改时两边同步）
