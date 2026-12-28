#!/usr/bin/env node
import { Command } from "commander";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { gunzipSync } from "node:zlib";
import {
  diagnoseCrawl,
  diagnoseUrls,
  diagnosisToCsv,
  diagnosisToJson,
  diagnosisToMarkdown,
  diagnosisToPretty,
  RULE_POLICY,
  type DiagnosisReport,
} from "@argus/core";
import { startServer } from "./server.js";

interface CommonOptions {
  probeBots?: boolean;
  userAgent?: string;
  crawlieBin?: string;
  crawlieRaw?: string;
  outDir?: string;
  format?: string;
  failOn?: string;
}

function crawlieRawPath(opts: CommonOptions): string | undefined {
  return opts.crawlieRaw ?? (opts.outDir ? path.join(opts.outDir, "_crawlie_raw.json") : undefined);
}

function renderReport(report: DiagnosisReport, format: string): string {
  switch (format) {
    case "json":
      return diagnosisToJson(report);
    case "csv":
      return diagnosisToCsv(report);
    case "pretty":
      return diagnosisToPretty(report);
    case "markdown":
    case "md":
    default:
      return diagnosisToMarkdown(report);
  }
}

function writeReports(outDir: string, report: DiagnosisReport): void {
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "report.json"), diagnosisToJson(report), "utf8");
  writeFileSync(path.join(outDir, "report.md"), diagnosisToMarkdown(report), "utf8");
  writeFileSync(path.join(outDir, "report.csv"), diagnosisToCsv(report), "utf8");
}

function exitForReport(report: DiagnosisReport, failOn?: string): void {
  const errors = report.pages.filter((p) => p.verdictLevel === "error").length;
  const warns = report.pages.filter((p) => p.verdictLevel === "warn").length;
  if (failOn === "error" && errors > 0) process.exitCode = 1;
  if (failOn === "warn" && (errors > 0 || warns > 0)) process.exitCode = 1;
}

function emitReport(report: DiagnosisReport, opts: CommonOptions): void {
  if (opts.outDir) {
    writeReports(opts.outDir, report);
    console.error(`已写入 ${opts.outDir}/report.{md,csv,json}`);
  }
  console.log(renderReport(report, opts.format ?? "markdown"));
  for (const p of report.pages) console.error(`[done] ${p.url} -> ${p.verdict}`);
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
    .option("--probe-bots", "传给 crawlie 做 AI 爬虫 UA 探测")
    .option("--user-agent <ua>", "自定义页面检查 User-Agent（默认 crawlie (+https://crawlie.dev)）")
    .option("--crawlie-bin <path>", "自定义 crawlie 二进制路径")
    .option("--crawlie-raw <path>", "保存 crawlie 原始 JSON 的路径；指定 --out-dir 时默认写入 <out-dir>/_crawlie_raw.json")
    .option("--out-dir <dir>", "写入 report.md / report.csv / report.json 的目录")
    .option("--format <format>", "输出格式：markdown | json | csv | pretty", "markdown")
    .option("--fail-on <level>", "退出码门禁：none | error | warn", "none");
}

function toDiagnoseOptions(opts: CommonOptions) {
  return {
    crawlieBin: opts.crawlieBin,
    probeBots: Boolean(opts.probeBots),
    userAgent: opts.userAgent,
    crawlieRawPath: crawlieRawPath(opts),
  };
}

function packageVersion(): string {
  try {
    const pkg = JSON.parse(readFileSync(new URL("../../../package.json", import.meta.url), "utf8")) as {
      version?: string;
    };
    return pkg.version ?? "0.0.0";
  } catch {
    return "0.0.0";
  }
}

const program = new Command();
program.name("argus").description("Argus SEO 诊断 CLI（crawlie 采集 + 中文诊断层）").version(packageVersion());

addCommonOptions(program.command("check <url>").description("诊断单个 URL")).action(
  async (url: string, opts: CommonOptions) => {
    try {
      const report = await diagnoseUrls([url], toDiagnoseOptions(opts));
      emitReport(report, opts);
      exitForReport(report, opts.failOn);
    } catch (err) {
      console.error(`检查失败: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 2;
    }
  },
);

addCommonOptions(
  program
    .command("crawl <url>")
    .description("整站爬取并诊断（crawlie crawl）")
    .option("--max-pages <n>", "最大页面数", "50")
    .option("--max-depth <n>", "最大点击深度", "4")
    .option("--render", "用 headless Chrome 渲染后再检查（较慢）")
    .option("--check-external", "检查外链（默认关闭，较慢）"),
).action(
  async (
    url: string,
    opts: CommonOptions & { maxPages?: string; maxDepth?: string; render?: boolean; checkExternal?: boolean },
  ) => {
    try {
      const report = await diagnoseCrawl(url, {
        crawlieBin: opts.crawlieBin,
        probeBots: Boolean(opts.probeBots),
        userAgent: opts.userAgent,
        crawlieRawPath: crawlieRawPath(opts),
        maxPages: parseInt(opts.maxPages ?? "50", 10),
        maxDepth: parseInt(opts.maxDepth ?? "4", 10),
        render: Boolean(opts.render),
        checkExternal: Boolean(opts.checkExternal),
        useSitemap: false,
      });
      emitReport(report, opts);
      exitForReport(report, opts.failOn);
    } catch (err) {
      console.error(`检查失败: ${err instanceof Error ? err.message : String(err)}`);
      process.exitCode = 2;
    }
  },
);

addCommonOptions(
  program
    .command("batch")
    .description("批量诊断 URL")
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
  try {
    const report = await diagnoseUrls(urls, toDiagnoseOptions(opts));
    emitReport(report, opts);
    exitForReport(report, opts.failOn);
  } catch (err) {
    console.error(`检查失败: ${err instanceof Error ? err.message : String(err)}`);
    process.exitCode = 2;
  }
});

program
  .command("rules")
  .description("查看诊断层的规则策略（折叠规则与中文说明）")
  .option("--format <format>", "json | pretty", "json")
  .action((opts: { format?: string }) => {
    if (opts.format === "pretty") {
      console.log("已折叠（不进入主报告）：");
      for (const r of RULE_POLICY.mutedRules) console.log(`  ${r}`);
      console.log("中文说明：");
      for (const [rule, meta] of Object.entries(RULE_POLICY.ruleZh)) {
        console.log(`  ${rule}\t${meta.title}`);
      }
    } else {
      console.log(JSON.stringify(RULE_POLICY, null, 2));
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
