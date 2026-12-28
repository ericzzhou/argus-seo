import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { CrawlieIssue, CrawliePage } from "./types.js";

export interface CrawlieRunResult {
  pages: CrawliePage[];
  issues: CrawlieIssue[];
  summary?: Record<string, unknown>;
  agent?: Record<string, unknown>;
  raw?: unknown;
  rawPath?: string;
}

/** crawlie 内置默认 User-Agent（crawlie 原始 JSON 的 config.userAgent）。 */
export const CRAWLIE_DEFAULT_USER_AGENT = "crawlie (+https://crawlie.dev)";

/** 空值或 crawlie 默认 UA 视为“未自定义”。 */
export function normalizeUserAgent(userAgent?: string): string | undefined {
  const ua = userAgent?.trim();
  if (!ua || ua === CRAWLIE_DEFAULT_USER_AGENT) return undefined;
  return ua;
}

export interface CrawlieCrawlOptions {
  bin?: string;
  userAgent?: string;
  probeBots?: boolean;
  savePath?: string;
  maxPages?: number;
  maxDepth?: number;
  render?: boolean;
  checkExternal?: boolean;
  respectRobots?: boolean;
  useSitemap?: boolean;
}

function runCommand(cmd: string, args: string[], timeoutMs = 900_000): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(cmd, args, { stdio: ["ignore", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => child.kill("SIGTERM"), timeoutMs);
    child.stdout.on("data", (d) => (stdout += String(d)));
    child.stderr.on("data", (d) => (stderr += String(d)));
    child.on("error", (err) => {
      clearTimeout(timer);
      resolve({ code: 127, stdout, stderr: `${stderr}\n${err.message}` });
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

async function invokeCrawlie(
  subcommand: string[],
  options: { bin?: string; savePath?: string; timeoutMs?: number; configContents?: string } = {},
): Promise<CrawlieRunResult | null> {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "argus-seo-crawlie-"));
  const outFile = path.join(tmpDir, "crawlie.json");
  const configArgs: string[] = [];
  if (options.configContents) {
    const cfgFile = path.join(tmpDir, "crawlie.toml");
    writeFileSync(cfgFile, options.configContents, "utf8");
    configArgs.push("--config", cfgFile);
  }
  const fullArgs = [...subcommand, ...configArgs, "--format", "json", "-o", outFile, "-q"];
  try {
    const result = options.bin
      ? await runCommand(options.bin, fullArgs, options.timeoutMs)
      : await runCommand("npx", ["-y", "crawlie", ...fullArgs], options.timeoutMs);
    if (result.code !== 0) {
      console.error(`[warn] crawlie 退出码 ${result.code}: ${result.stderr.slice(-500)}`);
      return null;
    }
    const raw = JSON.parse(readFileSync(outFile, "utf8"));
    let rawPath: string | undefined;
    if (options.savePath) {
      try {
        mkdirSync(path.dirname(options.savePath), { recursive: true });
        copyFileSync(outFile, options.savePath);
        rawPath = options.savePath;
      } catch (err) {
        console.error(`[warn] 保存 crawlie 原始 JSON 失败 ${options.savePath}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    return {
      pages: (raw.pages ?? []) as CrawliePage[],
      issues: (raw.issues ?? []) as CrawlieIssue[],
      summary: raw.summary,
      agent: raw.agent,
      raw,
      rawPath,
    };
  } catch (err) {
    console.error(`[warn] crawlie 调用失败: ${err instanceof Error ? err.message : String(err)}`);
    return null;
  } finally {
    rmSync(tmpDir, { recursive: true, force: true });
  }
}

function crawlieTomlWithUserAgent(ua: string): string {
  return `[crawl]\nuser_agent = ${JSON.stringify(ua)}\n`;
}

function saveRaw(raw: unknown, savePath?: string): string | undefined {
  if (!savePath) return undefined;
  try {
    mkdirSync(path.dirname(savePath), { recursive: true });
    writeFileSync(savePath, JSON.stringify(raw, null, 2), "utf8");
    return savePath;
  } catch (err) {
    console.error(
      `[warn] 保存 crawlie 原始 JSON 失败 ${savePath}: ${err instanceof Error ? err.message : String(err)}`,
    );
    return undefined;
  }
}

/**
 * 自定义 UA 的单页/列表检查：`crawlie audit` 不支持 --user-agent 也不读 crawlie.toml，
 * 因此逐 URL 用 `crawlie crawl --max-pages 1 --max-depth 0 --no-sitemap --config` 模拟单页检查，
 * 再合并成与 audit 相同结构的原始结果。
 */
async function runCrawlieAuditViaCrawl(
  urls: string[],
  options: { bin?: string; probeBots?: boolean; savePath?: string; userAgent: string },
): Promise<CrawlieRunResult | null> {
  const configContents = crawlieTomlWithUserAgent(options.userAgent);
  const pages: CrawliePage[] = [];
  const issues: CrawlieIssue[] = [];
  const brokenLinks: unknown[] = [];
  let baseRaw: Record<string, unknown> | null = null;
  for (const url of urls) {
    const flags = [url, "--max-pages", "1", "--max-depth", "0", "--no-sitemap"];
    if (options.probeBots) flags.push("--probe-bots");
    const res = await invokeCrawlie(["crawl", ...flags], { bin: options.bin, configContents });
    if (!res) return null;
    const raw = (res.raw ?? {}) as Record<string, unknown>;
    if (!baseRaw) baseRaw = raw;
    pages.push(...((raw.pages as CrawliePage[] | undefined) ?? []));
    issues.push(...((raw.issues as CrawlieIssue[] | undefined) ?? []));
    if (Array.isArray(raw.brokenLinks)) brokenLinks.push(...raw.brokenLinks);
  }
  if (!baseRaw) return null;
  const merged: Record<string, unknown> = { ...baseRaw, pages, issues };
  if (brokenLinks.length > 0) merged.brokenLinks = brokenLinks;
  const rawPath = saveRaw(merged, options.savePath);
  return {
    pages,
    issues,
    summary: merged.summary as Record<string, unknown> | undefined,
    agent: merged.agent as Record<string, unknown> | undefined,
    raw: merged,
    rawPath,
  };
}

/** `crawlie audit URL...` — 单页 / URL 列表。 */
export async function runCrawlie(
  urls: string[],
  options: { bin?: string; probeBots?: boolean; savePath?: string; userAgent?: string } = {},
): Promise<CrawlieRunResult | null> {
  if (urls.length === 0) return null;
  const customUa = normalizeUserAgent(options.userAgent);
  if (customUa) {
    return runCrawlieAuditViaCrawl(urls, {
      bin: options.bin,
      probeBots: options.probeBots,
      savePath: options.savePath,
      userAgent: customUa,
    });
  }
  const flags = [...urls];
  if (options.probeBots) flags.push("--probe-bots");
  return invokeCrawlie(["audit", ...flags], { bin: options.bin, savePath: options.savePath });
}

/** `crawlie crawl URL` — 整站爬取。输出结构与 audit 相同。 */
export async function runCrawlieCrawl(url: string, options: CrawlieCrawlOptions = {}): Promise<CrawlieRunResult | null> {
  if (!url) return null;
  const flags = [url];
  if (options.maxPages && options.maxPages > 0) flags.push("--max-pages", String(options.maxPages));
  if (options.maxDepth && options.maxDepth > 0) flags.push("--max-depth", String(options.maxDepth));
  if (options.render) flags.push("--render");
  if (options.checkExternal === false) flags.push("--no-external-checks");
  if (options.respectRobots === false) flags.push("--no-robots");
  if (options.useSitemap === false) flags.push("--no-sitemap");
  if (options.probeBots) flags.push("--probe-bots");
  else flags.push("--no-agent-checks");
  const customUa = normalizeUserAgent(options.userAgent);
  return invokeCrawlie(["crawl", ...flags], {
    bin: options.bin,
    savePath: options.savePath,
    configContents: customUa ? crawlieTomlWithUserAgent(customUa) : undefined,
  });
}
