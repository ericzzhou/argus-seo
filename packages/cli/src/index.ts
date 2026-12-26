#!/usr/bin/env node
import { Command } from "commander";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import { runAudit, runBatch, RULE_META, toCsv, toMarkdown, toJson, type AuditResult, type AuditOptions } from "@argus/core";
import { startServer } from "./server.js";

const ALL_RULES = { ...RULE_META };
// 当前默认只跑通用规则；站点专属插件需在确认后显式注册
const DEFAULT_PLUGINS: NonNullable<AuditOptions["plugins"]> = [];

interface CommonOptions {
  browser?: boolean;
  crawlie?: boolean;
  variants?: boolean;
  probeBots?: boolean;
  ua?: string;
  crawlieBin?: string;
  crawlieRaw?: string;
  egoBrowserBin?: string;
  screenshotDir?: string;
  outDir?: string;
  format?: string;
  failOn?: string;
}

function toAuditOptions(opts: CommonOptions): AuditOptions {
  return {
    useBrowser: Boolean(opts.browser),
    useCrawlie: opts.crawlie !== false,
    useVariants: opts.variants !== false,
    probeBots: Boolean(opts.probeBots),
    ua: opts.ua,
    crawlieBin: opts.crawlieBin,
    crawlieRawPath: opts.crawlieRaw ?? (opts.outDir ? path.join(opts.outDir, "_crawlie_raw.json") : undefined),
    egoBrowserBin: opts.egoBrowserBin,
    screenshotDir: opts.screenshotDir,
    plugins: DEFAULT_PLUGINS,
  };
}

function outputByFormat(results: AuditResult[], format: string): string {
  switch (format) {
    case "json":
      return toJson(results);
    case "csv":
      return toCsv(results);
    case "markdown":
    case "md":
      return toMarkdown(results);
    default: {
      const lines = results.map((r) => {
        const s = r.summary;
        return `${s.url} | ${s.pageType} | HTTP ${s.status} | ERROR ${s.errors} | WARN ${s.warnings} | ${s.conclusion}`;
      });
      return lines.join("\n");
    }
  }
}

function writeReports(outDir: string, results: AuditResult[]): void {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "report.json"), toJson(results), "utf8");
  writeFileSync(path.join(outDir, "report.md"), toMarkdown(results), "utf8");
  writeFileSync(path.join(outDir, "report.csv"), toCsv(results), "utf8");
}

function exitForFindings(results: AuditResult[], failOn?: string): void {
  const errors = results.reduce((n, r) => n + r.summary.errors, 0);
  const warnings = results.reduce((n, r) => n + r.summary.warnings, 0);
  if (failOn === "error" && errors > 0) process.exitCode = 1;
  if (failOn === "warn" && (errors > 0 || warnings > 0)) process.exitCode = 1;
}

function emitResult(result: AuditResult, opts: CommonOptions): void {
  if (opts.outDir) {
    writeReports(opts.outDir, [result]);
    console.error(`已写入 ${opts.outDir}/report.{md,csv,json}`);
  }
  console.log(outputByFormat([result], opts.format ?? "markdown"));
  console.error(`[done] ${result.summary.url} -> ${result.summary.conclusion} (errors=${result.summary.errors}, warnings=${result.summary.warnings})`);
}

async function fetchSitemap(url: string, depth = 0): Promise<string[]> {
  if (depth > 2) return [];
  const resp = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0" } });
  if (!resp.ok) return [];
  let buf = Buffer.from(await resp.arrayBuffer());
  if (buf[0] === 0x1f && buf[1] === 0x8b) buf = gunzipSync(buf);
  const text = buf.toString("utf8");
  const locs = Array.from(text.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/g)).map((m) => m[1]);
  if (text.includes("<sitemapindex")) {
    const all: string[] = [];
    for (const loc of locs) all.push(...(await fetchSitemap(loc, depth + 1)));
    return all;
  }
  return locs;
}

function addCommonOptions(cmd: Command): Command {
  return cmd
    .option("--browser", "使用 ego lite 做浏览器渲染对比与截图")
    .option("--no-crawlie", "跳过 crawlie 通用检查")
    .option("--no-variants", "跳过变种 URL（utm/track）验证")
    .option("--probe-bots", "传给 crawlie 做 AI 爬虫 UA 探测")
    .option("--ua <ua>", "原始 HTML 抓取 User-Agent")
    .option("--crawlie-bin <path>", "自定义 crawlie 二进制路径")
    .option("--crawlie-raw <path>", "保存 crawlie 原始 JSON 的路径；指定 --out-dir 时默认写入 <out-dir>/_crawlie_raw.json")
    .option("--ego-browser-bin <path>", "自定义 ego-browser 路径")
    .option("--screenshot-dir <dir>", "浏览器截图保存目录")
    .option("--out-dir <dir>", "写入 report.md / report.csv / report.json 的目录")
    .option("--format <format>", "输出格式：markdown | json | csv | pretty", "markdown")
    .option("--fail-on <level>", "退出码门禁：none | error | warn", "none");
}

const program = new Command();
program.name("argus").description("Argus SEO/GEO technical audit CLI").version("0.1.0");

addCommonOptions(program.command("check <url>").description("检查单个 URL")).action(async (url: string, opts: CommonOptions) => {
  try {
    const result = await runAudit(url, toAuditOptions(opts));
    emitResult(result, opts);
    exitForFindings([result], opts.failOn);
  } catch (err) {
    console.error(`检查失败: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  }
});

addCommonOptions(
  program
    .command("batch")
    .description("批量检查 URL")
    .option("--file <file>", "URL 列表文件，一行一个")
    .option("--sitemap <url>", "sitemap URL")
    .option("--max-urls <n>", "最大 URL 数", "20"),
).action(async (opts: CommonOptions & { file?: string; sitemap?: string; maxUrls?: string }) => {
  let urls: string[] = [];
  if (opts.file) {
    urls = readFileSync(opts.file, "utf8")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#"));
  }
  if (opts.sitemap) {
    const limit = parseInt(opts.maxUrls ?? "20", 10);
    urls.push(...(await fetchSitemap(opts.sitemap)).slice(0, limit));
  }
  urls = Array.from(new Set(urls));
  if (urls.length === 0) {
    console.error("请提供 --file 或 --sitemap");
    process.exitCode = 2;
    return;
  }
  const batch = await runBatch(urls, toAuditOptions(opts));
  if (opts.outDir) writeReports(opts.outDir, batch.results);
  console.log(outputByFormat(batch.results, opts.format ?? "markdown"));
  for (const r of batch.results) console.error(`[done] ${r.summary.url} -> ${r.summary.conclusion}`);
  exitForFindings(batch.results, opts.failOn);
});

program
  .command("rules")
  .description("输出规则编号、标题、级别与归属")
  .option("--format <format>", "json | pretty", "json")
  .action((opts: { format?: string }) => {
    if (opts.format === "pretty") {
      for (const [id, meta] of Object.entries(ALL_RULES)) {
        console.log(`${id}\t${meta.severity}\t${meta.title}`);
      }
    } else {
      console.log(JSON.stringify(ALL_RULES, null, 2));
    }
  });

program
  .command("serve")
  .description("启动本地 Web 服务，给人类在浏览器中使用")
  .option("--port <port>", "监听端口", "4317")
  .option("--host <host>", "监听地址", "127.0.0.1")
  .action((opts: { port?: string; host?: string }) => {
    startServer(parseInt(opts.port ?? "4317", 10), opts.host ?? "127.0.0.1");
  });

program.parseAsync(process.argv).catch((err) => {
  console.error(err);
  process.exitCode = 2;
});
