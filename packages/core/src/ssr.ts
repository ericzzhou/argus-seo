// 正文 SSR 检查（通用规则）：用本机 ego-browser 渲染页面，对比原始 HTML 与渲染后的正文词数。
// 渲染后词数明显多于原始 HTML → 主内容依赖 JavaScript 渲染，不执行 JS 的爬虫看不到。

import { spawn } from "node:child_process";
import type { DiagnosisIssue } from "./types.js";

export interface SsrCheckResult {
  checked: boolean;
  rawWords: number;
  renderedWords: number;
  issue?: DiagnosisIssue;
}

function numberOrZero(v: unknown): number {
  return typeof v === "number" && Number.isFinite(v) ? v : 0;
}

async function renderWords(url: string, bin: string): Promise<number | null> {
  const taskName = `argus-ssr-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const js = `
const task = await createTaskSpace(${JSON.stringify(taskName)});
const page = task.page("p1");
try {
  await page.goto(${JSON.stringify(url)});
} catch (e) {
  try { await page.waitForFunction(() => document.readyState !== "loading", undefined, { timeout: 3000 }); } catch (_) {}
}
const data = await page.evaluate(async () => {
  const count = () => {
    const t = (document.body && document.body.innerText) || "";
    return t.trim().split(/\\s+/).filter(Boolean).length;
  };
  // 等客户端内容渲染稳定：连续 3 次读数相同再停，最多约 7.5 秒
  let last = -1;
  let stable = 0;
  for (let i = 0; i < 25; i++) {
    await new Promise((r) => setTimeout(r, 300));
    const cur = count();
    if (cur === last) {
      stable++;
      if (stable >= 2) break;
    } else {
      stable = 0;
      last = cur;
    }
  }
  return { words: count() };
});
console.log(JSON.stringify({ words: data.words }));
await task.finish({ keep: [] });
`;
  return await new Promise<number | null>((resolve) => {
    const child = spawn(bin, ["nodejs"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      try {
        child.kill("SIGKILL");
      } catch {
        /* ignore */
      }
    }, 60_000);
    child.stdout.on("data", (d) => (stdout += String(d)));
    child.stderr.on("data", (d) => (stderr += String(d)));
    child.on("error", (err) => {
      clearTimeout(timer);
      console.error(`[warn] 无法启动 ${bin}: ${err.message}`);
      resolve(null);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code !== 0) {
        console.error(`[warn] ego-browser 渲染失败 ${url}: ${stderr.slice(-300)}`);
        resolve(null);
        return;
      }
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        if (!lines[i].startsWith("{")) continue;
        try {
          const parsed = JSON.parse(lines[i]) as { words?: unknown };
          if (typeof parsed.words === "number") {
            resolve(parsed.words);
            return;
          }
        } catch {
          /* continue */
        }
      }
      resolve(null);
    });
    child.stdin.write(js);
    child.stdin.end();
  });
}

/**
 * 原始 HTML 词数来自 crawlie 的 page.wordCount；渲染后词数由 ego-browser 读取 document.body.innerText。
 * 判定：渲染后比原始 HTML 多 ≥150 词，且渲染后 ≥ 原始 HTML 的 1.5 倍。
 */
export async function checkPageSsr(
  url: string,
  rawWordCount: unknown,
  options: { bin?: string; renderer?: (url: string) => Promise<number | null> } = {},
): Promise<SsrCheckResult> {
  const rawWords = numberOrZero(rawWordCount);
  let renderedWords: number | null;
  if (options.renderer) {
    try {
      renderedWords = await options.renderer(url);
    } catch {
      renderedWords = null;
    }
  } else {
    renderedWords = await renderWords(url, options.bin ?? process.env.EGO_BROWSER_BIN ?? "ego-browser");
  }
  if (renderedWords === null) return { checked: false, rawWords, renderedWords: 0 };

  const added = renderedWords - rawWords;
  const requiresJs = added >= 150 && renderedWords >= Math.max(200, rawWords * 1.5);
  if (requiresJs) {
    return {
      checked: true,
      rawWords,
      renderedWords,
      issue: {
        level: "error",
        title: "正文依赖 JavaScript 渲染",
        evidence: [`原始 HTML ${rawWords} 词，浏览器渲染后 ${renderedWords} 词（多 ${added} 词）`],
        fix: "主内容改为服务端直出（SSR），避免不执行 JS 的爬虫与 AI 抓取器看不到正文",
      },
    };
  }
  return { checked: true, rawWords, renderedWords };
}
