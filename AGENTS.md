# AGENTS.md

This file provides guidance to AI coding agents (Codex, Cursor, Claude Code, and other AGENTS.md-aware tools) when working with code in this repository.

Repository: https://github.com/ericzzhou/argus-seo
Keep this file in sync with `CLAUDE.md` (the Claude Code equivalent).

## Overview

Argus is a general-purpose SEO diagnosis tool. **crawlie is the engine** (external CLI, original source, NOT forked): Argus runs `crawlie audit --format json` and adds a **Chinese diagnosis layer** on top (`packages/core/src/diagnosis.ts`) that turns crawlie's 150+ English rules into a conclusion-first Chinese report: 结论 → 需要关注（按根因合并，带证据和修法）→ 已通过 → 折叠的低优先提示.

Driven by a CLI (`packages/cli`) and a lightweight React UI (`web/`) served by the CLI's local Hono server. TypeScript sources are executed directly with `tsx` — core/cli have no build step (`main` points at `src/index.ts`); only `web` is bundled.

## Commands

```bash
npm install
npm run dev                            # 一条命令：API (4317) + Vite (5173) 一起起
npm run dev:api                        # 只起后端 API
npm run typecheck                      # tsc -p tsconfig.base.json --noEmit
npm run build:web                      # vite build -> web/dist (required before `serve`)
npm run cli -- check "URL"             # single URL diagnosis (markdown output)
npm run cli -- check "URL" --out-dir ./out
npm run cli -- check "URL" --format json
npm run cli -- crawl "URL" --max-pages 50 --max-depth 4   # whole-site crawl (crawlie crawl)
npm run cli -- batch --file urls.txt --out-dir ./out
npm run cli -- batch --sitemap "..." --max-urls 20
npm run cli -- rules --format pretty   # show diagnosis-layer policy (muted rules + Chinese labels)
npm run serve                          # single process: API + web/dist at http://127.0.0.1:4317
```

Output formats: `markdown` (default), `json`, `csv`, `pretty`; `--fail-on error|warn` exits 1 for CI. Verification: `npm run typecheck` and `npm run build:web` (no test suite or linter).

Prerequisites: Node.js 20+, and `crawlie` (invoked with `npx -y crawlie audit`; point to a local binary with `--crawlie-bin`).

## Pipeline

`diagnoseUrls(urls, options)` in `packages/core/src/diagnosis.ts`:

1. `runCrawlie` (`crawlie.ts`) — runs `npx -y crawlie audit <urls...> --format json -o <tmp> -q [--probe-bots]`. Saves raw JSON to `crawlieRawPath` when provided. CLI `--out-dir` defaults to `<out-dir>/_crawlie_raw.json`; server saves to `out/crawlie/<slug>-<timestamp>.json`. Custom `userAgent` (default `crawlie (+https://crawlie.dev)`, normalized away) switches audit to per-URL `crawlie crawl --max-pages 1 --max-depth 0 --no-sitemap --config <tmp crawlie.toml with [crawl] user_agent>` and crawl to `--config`; `buildDiagnosis` also applies it to broken-link re-checks and JSON-LD fetches. Exposed as CLI `--user-agent`, server body `userAgent`, and Web settings / advanced options.
2. `buildDiagnosis` — converts `pages` + `issues` into `DiagnosisReport`:
   - Muted rules (`MUTED_RULES`, plus `a11y-*`) are counted in `muted` and hidden from the main report.
   - `broken-link` targets are re-requested with a browser UA; only 404/410/5xx count as real broken links; unconfirmed failures fold into `broken-link(unconfirmed)`.
   - Soft 404 detection (200 + noindex + canonicalised + no H1 or very short title) absorbs `h1-missing` / `noindex` / `canonicalised` / `noindex-canonical-conflict` / `title-too-short` into one issue.
   - Canonical / meta robots rule: canonical uses a query-param whitelist keeping only `page` (when `page>=2`); all tracking, filter, and sort params are stripped, and pages without `page` or with `page=1` point to the clean base URL. Any canonical that does not match this expected URL gets a WARN「canonical 不符合参数白名单」. Site-wide no noindex: any `noindex` gets a WARN「页面设置了 noindex」.
   - `schema-missing-recommended` is aggregated by type/detail into one advice issue.
   - Remaining rules are grouped per rule and mapped to Chinese via `RULE_ZH` (fallback: crawlie English title).
   - `passed` and `verdict` / `verdictLevel` (`error` | `warn` | `advice` | `pass`) are computed from crawlie page fields.
   - JSON-LD field checks (`jsonld.ts`, `checkPageJsonLd`) — for pages with `schemaTypes` or `invalidJsonld > 0`, fetches the raw HTML once and checks: each standalone JSON-LD block has `@context`; URLs (`url` / `@id` / `item`) carry no tracking/sort params (`track`, `utm_*`, `sort`, `sort_by`…); `image` / `logo` values are absolute https URLs. Issues are error-level and merge into the page's issue list; a clean pass adds a `passed` chip. `buildDiagnosis` runs this in parallel with broken-link verification.
   - SSR content check (`ssr.ts`, `checkPageSsr`) — for 200 pages, renders with local `ego-browser` (waits until `document.body.innerText` word count settles, max ~7.5s) and compares rendered words with crawlie's raw `wordCount`; flags ERROR「正文依赖 JavaScript 渲染」when rendered adds ≥150 words and is ≥1.5× raw. If ego-browser is missing or rendering fails the check is skipped (`checked: false`) and the old raw-word-count pass item is kept as fallback. Renders run with concurrency 2.
3. Output helpers: `diagnosisToMarkdown`, `diagnosisToJson`, `diagnosisToCsv`, `diagnosisToPretty`.

**Variant URLs are NOT auto-generated**: to check a `?utm_source=...` / `?track=...` / `?sort_by=3` URL, the user pastes that URL (or passes several URLs / a URL list) — crawlie already accepts multiple URLs.

## Rule policy

- Default is generic rules only; no site plugins currently exist.
- When the user asks to add a check, ask first whether it is a generic rule or site-specific, and ask what kind of site/page if unclear; add checks incrementally.
- Prefer mapping/aggregating crawlie rules in `diagnosis.ts` (no crawlie fork). Do not add new custom crawling unless the user explicitly asks for a check crawlie cannot express.
- Known gaps (not covered yet): other JSON-LD field-level checks (e.g. offers internals), page-2 pagination checks, `data-qa-itemcard` SSR, mobile/PC UA redirects.

## Web server

`packages/cli/src/server.ts` is a Hono app:
- `GET /api/health`, `GET /api/rules` (returns `RULE_POLICY`)
- `POST /api/audits` (`{ url?, urls?, mode?: "audit" | "crawl", probeBots?, maxPages?, maxDepth?, render?, checkExternal? }` → `DiagnosisReport`, saved via `ReportStore` to `out/reports/`, returns `id`)
- `GET /api/reports`, `GET /api/reports/diff?from=&to=`, `GET /api/reports/:id`, `DELETE /api/reports/:id`, `GET /api/reports/:id/export?format=md|csv|json`
- Static serving of `web/dist` resolved relative to the server source file.

The React UI (`web/src/`) is built with Mantine 9 (`@mantine/core`, `@tabler/icons-react`) with built-in light/dark color scheme; it mirrors the crawlie desktop app in Chinese: sidebar (新建检查 / 历史报告 / 设置), StartView (单页 / URL 列表 / 整站爬取 + advanced options), ResultsView (概览 / 问题 / 页面 tabs, filters, page detail), ReportsView (saved reports + compare/diff), SettingsView (dark mode + defaults in localStorage). It only calls these APIs and contains no rule logic.

## Desktop client (Electron)

- `desktop/main.ts` — Electron main process: bundles `packages/cli/src/server.ts` via esbuild (`desktop/build.mjs` → `desktop/dist/main.cjs`), picks a free localhost port, starts the Hono API with `ServerConfig` (`webDist`, `reportsDir`, `crawlieOutDir`, `crawlieBin`, `ssrRenderer`), opens a BrowserWindow, and wires `electron-updater` (GitHub Releases, owner `ericzzhou`, repo `argus-seo`) with IPC events `updater:status` / `updater:check` / `updater:install` / `app:version`.
- `desktop/preload.cjs` exposes `window.argusUpdater` (`getStatus`, `getVersion`, `onStatus`, `check`, `install`); the web UI (`web/src/components/UpdateBanner.tsx`, SettingsView) subscribes to it. Browser mode has no `window.argusUpdater`.
- Packaged app: resources contain `web/` (web/dist) and `bin/crawlie` (vendored by `desktop/build.mjs`); reports/raw JSON live under `app.getPath("userData")`. Dev mode uses repo `web/dist` and `out/`.
- In Electron, `ssrRenderer` uses a hidden BrowserWindow to measure rendered word count, so `ego-browser` is not needed on end-user machines.
- Commands: `npm run desktop:dev`, `npm run desktop:dist` (electron-builder → `desktop/release/`), `npm run desktop:publish` (needs `GH_TOKEN`). Root `package.json` holds the `build` (electron-builder) config and `main: desktop/dist/main.cjs`. Auto-update on macOS needs code signing. Release notes on GitHub Releases are generated automatically by the workflow from commits since the previous tag (`git log prevTag..newTag`); tag `vX.Y.Z` must match `package.json` version.

## Conventions

- ESM throughout (`"type": "module"`); relative imports in core use `.js` extensions even in `.ts` source files. Workspace packages are imported by name (`@argus/core`).
- User-facing output is in Chinese; rule IDs and code identifiers are English.
- README.md is the user-facing doc (Chinese) — keep it in sync when changing commands or policy.

## 发布说明规范（GitHub Release Notes）

每次发布 `vX.Y.Z` 时，GitHub Release 必须带发布说明，格式统一如下：

```markdown
## 更新内容

### 新功能
- 面向用户的变更说明，中文一句话，必要时用反引号标注命令/字段/规则名

### 修复与优化
- 修复或体验优化说明

### 其他
- 文档、CI、构建等不需要用户操作的变更

**完整变更记录**：https://github.com/ericzzhou/argus-seo/compare/vPREV...vX.Y.Z
```

要求：
- 标题固定为 `## 更新内容`；小节按 `### 新功能`、`### 修复与优化`、`### 其他` 顺序排列，没有内容的小节省略。
- 每条用 `- ` 开头，写明对用户的结果，不只抄提交标题；不要包含 `chore: release` 这类发版提交。
- 除首个版本外，结尾必须附 `**完整变更记录**` 指向 `compare/vPREV...vX.Y.Z`；首个版本省略该行。
- 新版本由 `.github/workflows/desktop-release.yml` 按 `feat` / `fix|style|refactor|perf` / 其他提交自动归类生成初稿；手动补写或修正发布说明时必须保持上述格式。
