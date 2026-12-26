import { spawn } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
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

export interface CrawlieCrawlOptions {
  bin?: string;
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
  options: { bin?: string; savePath?: string; timeoutMs?: number } = {},
): Promise<CrawlieRunResult | null> {
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "argus-seo-crawlie-"));
  const outFile = path.join(tmpDir, "crawlie.json");
  const fullArgs = [...subcommand, "--format", "json", "-o", outFile, "-q"];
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

/** `crawlie audit URL...` — 单页 / URL 列表。 */
export async function runCrawlie(
  urls: string[],
  options: { bin?: string; probeBots?: boolean; savePath?: string } = {},
): Promise<CrawlieRunResult | null> {
  if (urls.length === 0) return null;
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
  return invokeCrawlie(["crawl", ...flags], { bin: options.bin, savePath: options.savePath });
}
