import { spawn } from "node:child_process";
import { mkdirSync, readFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import type { BrowserRendered, BrowserResult } from "./types.js";

export async function collectRendered(
  url: string,
  options: { bin?: string; screenshotDir?: string; includeDataUrl?: boolean } = {},
): Promise<BrowserResult> {
  const bin = options.bin ?? "ego-browser";
  const safeSlug = new URL(url).pathname.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "page";
  const baseDir = options.screenshotDir ?? path.join(os.tmpdir(), "argus-seo-audit");
  mkdirSync(baseDir, { recursive: true });
  const screenshotPath = path.join(baseDir, `${safeSlug}-${Date.now()}.png`);
  const taskName = `argus-seo-${Date.now()}`;

  const js = `
const task = await createTaskSpace("${taskName}");
const page = task.page("p1");
try {
  await page.goto(${JSON.stringify(url)});
} catch (e) {
  // 重页面可能 load 超时，但 DOM 已进入 interactive；继续读取当前 Page
  try { await page.waitForFunction(() => document.readyState !== "loading", undefined, { timeout: 3000 }); } catch (_) {}
}
const data = await page.evaluate(() => {
  const metaContent = (name) => {
    const el = document.querySelector('meta[name="' + name + '"]');
    return el ? (el.getAttribute('content') || '') : '';
  };
  const canonicalEl = document.querySelector('link[rel="canonical"]');
  const h1s = [...document.querySelectorAll('h1')].map((el) => {
    const st = getComputedStyle(el);
    const rect = el.getBoundingClientRect();
    const hidden = st.display === 'none' || st.visibility === 'hidden' || el.hidden
      || el.getAttribute('aria-hidden') === 'true' || rect.width === 0 || rect.height === 0;
    return { text: (el.innerText || el.textContent || '').trim(), hidden };
  });
  const jsonldTypes = [];
  let jsonldCount = 0;
  for (const s of document.querySelectorAll('script[type="application/ld+json"]')) {
    jsonldCount++;
    try {
      const obj = JSON.parse(s.textContent || '{}');
      const visit = (x) => {
        if (!x || typeof x !== 'object') return;
        if (Array.isArray(x)) return x.forEach(visit);
        const t = x['@type'];
        if (typeof t === 'string') jsonldTypes.push(t);
        else if (Array.isArray(t)) t.forEach(v => typeof v === 'string' && jsonldTypes.push(v));
        Object.values(x).forEach(visit);
      };
      visit(obj);
    } catch (e) {}
  }
  return {
    title: document.title || '',
    metaDescription: metaContent('description'),
    metaRobots: metaContent('robots'),
    canonical: canonicalEl ? canonicalEl.getAttribute('href') : '',
    h1s,
    jsonldCount,
    jsonldTypes: [...new Set(jsonldTypes)],
    cards: document.querySelectorAll('[data-qa-itemcard]').length,
    productLinks: new Set([...document.querySelectorAll('a[href*="/us/en/p/"]')].map(a => a.getAttribute('href').split('?')[0])).size,
  };
});
const shot = await page.screenshot({ path: ${JSON.stringify(screenshotPath)} });
console.log(JSON.stringify({ rendered: data, screenshot: shot }));
await task.finish({ keep: [] });
`;

  const parsed = await new Promise<{ rendered: BrowserRendered; screenshot?: string }>((resolve, reject) => {
    const child = spawn(bin, ["nodejs"], { stdio: ["pipe", "pipe", "pipe"] });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => (stdout += String(chunk)));
    child.stderr.on("data", (chunk) => (stderr += String(chunk)));
    child.on("error", (err) => reject(new Error(`无法启动 ${bin}: ${err.message}`)));
    child.on("close", (code) => {
      if (code !== 0) return reject(new Error(`${bin} 失败: ${stderr.slice(-800)}`));
      const lines = stdout.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      for (let i = lines.length - 1; i >= 0; i--) {
        if (lines[i].startsWith("{")) {
          try {
            return resolve(JSON.parse(lines[i]));
          } catch {
            // continue
          }
        }
      }
      reject(new Error(`无法解析 ${bin} 输出: ${stdout.slice(-400)}`));
    });
    child.stdin.write(js);
    child.stdin.end();
  });

  const result: BrowserResult = {
    rendered: parsed.rendered,
    screenshotPath: parsed.screenshot ?? screenshotPath,
  };
  if (options.includeDataUrl) {
    try {
      const bytes = readFileSync(result.screenshotPath);
      result.screenshotDataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
    } catch {
      // ignore
    }
  }
  return result;
}
