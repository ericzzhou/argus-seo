import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import { runAudit, RULE_META, type AuditResult } from "@argus/core";
import { yamiPlugin, yamiRuleMeta } from "@argus/plugin-yami";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

const here = fileURLToPath(new URL(".", import.meta.url));
const defaultWebDist = path.resolve(here, "../../../web/dist");

export function createApp(webDist = defaultWebDist): Hono {
  const app = new Hono();

  app.get("/api/health", (c) => c.json({ ok: true, name: "argus", version: "0.1.0" }));

  app.get("/api/rules", (c) => c.json({ ...RULE_META, ...yamiRuleMeta }));

  app.post("/api/audits", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid JSON body" }, 400);
    }
    const url = typeof body.url === "string" ? body.url.trim() : "";
    if (!url) return c.json({ error: "url is required" }, 400);
    try {
      const result: AuditResult = await runAudit(url, {
        useBrowser: Boolean(body.browser),
        useCrawlie: body.crawlie !== false,
        probeBots: Boolean(body.probeBots),
        plugins: [yamiPlugin],
      });
      if (result.browser?.screenshotPath && existsSync(result.browser.screenshotPath)) {
        const bytes = readFileSync(result.browser.screenshotPath);
        result.browser.screenshotDataUrl = `data:image/png;base64,${bytes.toString("base64")}`;
      }
      return c.json(result);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  // 静态资源：web/dist
  app.get("*", (c) => {
    const url = new URL(c.req.url);
    const rel = url.pathname === "/" ? "index.html" : url.pathname.replace(/^\/+/, "");
    let filePath = path.join(webDist, rel);
    if (!filePath.startsWith(webDist)) return c.text("not found", 404);
    if (!existsSync(filePath)) filePath = path.join(webDist, "index.html");
    if (!existsSync(filePath)) return c.text("Web 前端尚未构建，请先运行 npm run build:web", 404);
    const ext = path.extname(filePath).toLowerCase();
    return new Response(readFileSync(filePath), {
      headers: { "Content-Type": MIME[ext] ?? "application/octet-stream" },
    });
  });

  return app;
}

export function startServer(port = 4317, host = "127.0.0.1", webDist = defaultWebDist): void {
  const app = createApp(webDist);
  serve({ fetch: app.fetch, port, hostname: host }, (info) => {
    console.log(`argus server running at http://${host}:${info.port}`);
  });
}
