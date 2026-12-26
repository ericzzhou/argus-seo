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

export async function runCrawlie(
  urls: string[],
  options: { bin?: string; probeBots?: boolean; savePath?: string } = {},
): Promise<CrawlieRunResult | null> {
  if (urls.length === 0) return null;
  const tmpDir = mkdtempSync(path.join(os.tmpdir(), "argus-seo-crawlie-"));
  const outFile = path.join(tmpDir, "crawlie.json");
  const args = ["-y", "crawlie", "audit", ...urls, "--format", "json", "-o", outFile, "-q"];
  if (options.probeBots) args.push("--probe-bots");

  try {
    const bin = options.bin;
    let result;
    if (bin) {
      result = await runCommand(bin, ["audit", ...urls, "--format", "json", "-o", outFile, "-q", ...(options.probeBots ? ["--probe-bots"] : [])]);
    } else {
      result = await runCommand("npx", args);
    }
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
