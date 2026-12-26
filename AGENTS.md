# AGENTS.md

This file provides guidance to AI coding agents (Codex, Cursor, Claude Code, and other AGENTS.md-aware tools) when working with code in this repository.

Repository: https://github.com/ericzzhou/argus-seo
Keep this file in sync with `CLAUDE.md` (the Claude Code equivalent).

## Overview

Argus is an SEO/GEO technical audit tool: a generic rule engine (`packages/core`) that supports optional site-specific plugins (`plugins/*`), driven by a CLI (`packages/cli`) and a lightweight React UI (`web/`) served by the CLI's local Hono server. TypeScript sources are executed directly with `tsx` — core/cli/plugins have no build step (`main` points at `src/index.ts`); only `web` is bundled.

**当前默认只跑通用规则**：CLI 和 Web server 的 `DEFAULT_PLUGINS` 为空，不加载任何站点插件。`plugins/yami` 仅作为示例插件保留，需要用户明确要求时再启用。

## Commands

```bash
npm install
npm run typecheck                      # tsc -p tsconfig.base.json --noEmit (covers packages/* and web/src)
npm run build:web                      # vite build -> web/dist (required before `serve`)
npm run cli -- check "URL"             # single page audit
npm run cli -- check "URL" --no-crawlie --format pretty
npm run cli -- check "URL" --browser --format json --out-dir ./out
npm run cli -- batch --file urls.txt --out-dir ./out
npm run cli -- batch --sitemap "..." --max-urls 20
npm run cli -- rules --format pretty   # list all rule metadata (core + yami)
npm run serve                          # Hono server at http://127.0.0.1:4317
npm run dev:web                        # Vite dev server for the UI
```

Output formats: `markdown` (default), `json`, `csv`, `pretty`. `--fail-on error|warn` sets exit code 1 for CI. There is currently no test suite or linter — `npm run typecheck` and `npm run build:web` are the verification steps.

Prerequisites: Node.js 20+. Optional external tools: `crawlie` (invoked with `npx -y crawlie audit`; skip with `--no-crawlie` or point to a binary with `--crawlie-bin`) and `ego-browser` / ego lite (only used by `--browser`).

## Audit pipeline

`runAudit` in `packages/core/src/audit.ts`:

1. `fetchRaw` (`fetch.ts`) — manual-redirect fetch (max 8 hops); returns status, finalUrl, hop chain, raw HTML, byte size. Followed by `fetchRobots` (disallow rules for `User-agent: *`).
2. `parseLivePage` (`parse.ts`) — cheerio parse of the **raw (pre-JS) HTML** into `ParsedPage` (title/meta/canonical/hreflang/H1 visibility, JSON-LD blocks, `data-qa-itemcard` counts, word count, `__next_f` RSC payload bytes, etc.).
3. crawlie (`crawlie.ts`) — enabled by default; shells out to `npx -y crawlie audit` (external CLI), saves raw JSON to `options.crawlieRawPath` when provided, and maps a whitelist of its issues via `CRAWLIE_KEEP_RULES` in `rules.ts` into Argus rule IDs. Failures only warn and are ignored. Skipped with `--no-crawlie` / `crawlie:false`. Result includes `crawlieSummary`, `crawlieAgent`, `crawlieIssues`, `crawlieRawPath`; CLI `--out-dir` saves `<out-dir>/_crawlie_raw.json` (override with `--crawlie-raw`); the server saves to `out/crawlie/<slug>-<timestamp>.json`.
4. `analyzePage` — runs generic `G*` rules (hard-coded in `audit.ts`, metadata in `RULE_META` in `rules.ts`), then calls each `AuditPlugin.evaluate(ctx)` whose `domains` match the URL host (exact or subdomain suffix), then appends mapped crawlie issues. `C-BROKEN-LINK` candidates are re-verified by `filterBrokenLinks`: only confirmed 404/410 links are reported, so bot-blocked social/App Store links are not false positives.
5. Pagination (`checkPagination`) — when page 1 of a category/brand/collection page contains `?page=N` links, fetches page 2 and adds `P01`–`P05` checks (SSR pagination links, page-2 content change, TDK/H1, canonical, JSON-LD) plus a `pagination` object in the result.
6. Variant URLs (`checkVariants`) — by default fetches 11 variants of the clean URL: `utm`, `track`, `utm+track`, `sort`, `sort_by`, and each sort key combined with `utm` / `track` / both; adds generic `V01`–`V06` checks: canonical, TDK/H1, meta robots, OG tags, JSON-LD, and pagination (variant page 2 canonical keeping only `page`). Results go in `variants`; `--no-variants` / body `variants:false` skips it.
7. Optional browser diff (`browser.ts`) — spawns `ego-browser` (or `--ego-browser-bin`) with a JS scripting payload on stdin, extracts rendered DOM facts, and emits `BR01`–`BR04` findings for differences vs. raw HTML. Screenshots go to `--screenshot-dir` or a temp dir. A navigation `load` timeout does not fail the check as long as the page DOM is readable (the script continues with `page.evaluate()`), and browser failures are retried once with logs.

`pageTypeOf` classifies URLs by localized path shape (`/us/en/c/`, `/p/`, `/b/`, `/collections/`, `/story/`, `/article/`, home, other) — this is baked into core and assumes a `/<country>/<lang>/...` prefix such as `/us/en/`.

## Rule intake policy

- 默认只跑通用规则；不要默认加载站点插件。
- 用户要求补充检查规则时，如果用户没有说明是**通用规则**还是**站点定制规则**，必须先询问，不能自行归类。
- 如果无法确认站点类型或页面类型，先询问用户「是什么类型的网站 / 页面」。
- 规则按用户要求逐条、小步补充；不要一次性把一批定制规则塞回默认配置。
- 站点专属规则放进 `plugins/<site>`，确认后显式注册；通用规则放进 `packages/core/src/audit.ts` + `RULE_META`。

## Adding rules / plugins

- Generic rules belong in `analyzePage` (`packages/core/src/audit.ts`) plus a metadata entry in `RULE_META` (`packages/core/src/rules.ts`). Rules are keyed by ID (`G*` generic, `P*` pagination, `V*` variant URLs, `Y*` yami, `BR*` browser, `C-*` crawlie); severity is `ERROR | WARN | INFO`.
- Site-specific rules live in `plugins/<site>/src/index.ts` implementing `AuditPlugin` (see `plugins/yami`). Plugins declare `domains`, `rules` (ID → `RuleMeta`; missing metadata falls back to `INFO`), and `evaluate(ctx)` which calls `ctx.add(ruleId, ok, evidence, suggestion?)`. Rules can inspect `pageType`, `parsed`, `jsonLdNodes`, `products`, `canonical`, `search`, `pageNo`, `robotsMeta`.
- Plugins must be registered manually in **two** places: `DEFAULT_PLUGINS` / `ALL_RULES` in `packages/cli/src/index.ts` and the plugin list + `/api/rules` map in `packages/cli/src/server.ts`. A plugin only runs when the target host matches one of its `domains` (exact or subdomain suffix).

## Web server

`packages/cli/src/server.ts` is a Hono app: `GET /api/health`, `GET /api/rules`, `POST /api/audits` (`{ url, browser?, crawlie?, probeBots? }`), plus static serving of `web/dist` resolved relative to the server source file. The server loads the screenshot as a `screenshotDataUrl` in the audit response. The React UI (`web/src/App.tsx`) only calls these APIs and contains no rule logic.

## Conventions

- ESM throughout (`"type": "module"`); relative imports in core/plugins use `.js` extensions even in `.ts` source files. Workspace packages are imported by name (`@argus/core`, `@argus/plugin-yami`).
- User-facing output, rule titles, suggestions, and conclusions are in Chinese; rule IDs and code identifiers are English.
- README.md is the user-facing doc (Chinese) and includes the full CLI/plugin rule summary — keep it in sync when adding commands or plugins.
