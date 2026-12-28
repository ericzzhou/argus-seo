import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { Hono } from "hono";
import { serve } from "@hono/node-server";
import {
  CRAWLIE_DEFAULT_USER_AGENT,
  diagnoseCrawl,
  diagnoseUrls,
  diagnosisToCsv,
  diagnosisToJson,
  diagnosisToMarkdown,
  reportMeta,
  ReportStore,
  RULE_POLICY,
  type DiagnosisReport,
} from "@argus/core";

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

let cachedDefaults: { webDist: string; crawlieOutDir: string; reportsDir: string } | null = null;
function getDefaults() {
  if (!cachedDefaults) {
    const here = fileURLToPath(new URL(".", import.meta.url));
    cachedDefaults = {
      webDist: path.resolve(here, "../../../web/dist"),
      crawlieOutDir: path.resolve(here, "../../../out/crawlie"),
      reportsDir: path.resolve(here, "../../../out/reports"),
    };
  }
  return cachedDefaults;
}

function slugOf(url: string): string {
  try {
    return new URL(url).pathname.replace(/[^a-zA-Z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 80) || "page";
  } catch {
    return "page";
  }
}

function clampInt(v: unknown, fallback: number, min: number, max: number): number {
  const n = typeof v === "number" ? v : typeof v === "string" ? parseInt(v, 10) : NaN;
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, Math.round(n)));
}

export interface ServerConfig {
  webDist?: string;
  reportsDir?: string;
  crawlieOutDir?: string;
  crawlieBin?: string;
  version?: string;
  ssrRenderer?: (url: string) => Promise<number | null>;
}

function readPackageVersion(): string {
  try {
    const here = fileURLToPath(new URL(".", import.meta.url));
    const pkg = JSON.parse(readFileSync(path.resolve(here, "../../../package.json"), "utf8")) as { version?: string };
    return pkg.version ?? "unknown";
  } catch {
    return "unknown";
  }
}

export function createApp(config: ServerConfig = {}): Hono {
  const needDefaults = !config.webDist || !config.reportsDir || !config.crawlieOutDir;
  const defaults = needDefaults ? getDefaults() : null;
  const webDist = config.webDist ?? defaults!.webDist;
  const reportsDir = config.reportsDir ?? defaults!.reportsDir;
  const crawlieOutDir = config.crawlieOutDir ?? defaults!.crawlieOutDir;
  const crawlieBin = config.crawlieBin ?? process.env.ARGUS_CRAWLIe_BIN;
  const ssrRenderer = config.ssrRenderer;

  const version = config.version ?? readPackageVersion();
  const app = new Hono();
  const store = new ReportStore(reportsDir);

  app.get("/api/health", (c) =>
    c.json({ ok: true, name: "argus", version, defaultUserAgent: CRAWLIE_DEFAULT_USER_AGENT }),
  );

  app.get("/api/rules", (c) => c.json(RULE_POLICY));

  app.post("/api/audits", async (c) => {
    let body: Record<string, unknown>;
    try {
      body = await c.req.json();
    } catch {
      return c.json({ error: "invalid JSON body" }, 400);
    }
    const mode = body.mode === "crawl" ? "crawl" : "audit";
    const collected: string[] = [];
    if (typeof body.url === "string" && body.url.trim()) collected.push(body.url.trim());
    if (Array.isArray(body.urls)) {
      for (const u of body.urls) {
        if (typeof u === "string" && u.trim()) collected.push(u.trim());
      }
    }
    const urls = [...new Set(collected)];
    if (urls.length === 0) return c.json({ error: "url is required" }, 400);

    try {
      const probeBots = Boolean(body.probeBots);
      const userAgent = typeof body.userAgent === "string" ? body.userAgent.trim() : undefined;
      const prefix = mode === "crawl" ? "crawl-" : "";
      const crawlieRawPath = path.join(crawlieOutDir, `${prefix}${slugOf(urls[0])}-${Date.now()}.json`);
      let report: DiagnosisReport;
      if (mode === "crawl") {
        report = await diagnoseCrawl(urls[0], {
          probeBots,
          userAgent,
          crawlieRawPath,
          crawlieBin,
          ssrRenderer,
          maxPages: clampInt(body.maxPages, 50, 1, 200),
          maxDepth: clampInt(body.maxDepth, 4, 1, 10),
          render: Boolean(body.render),
          checkExternal: body.checkExternal === true,
          useSitemap: false,
        });
      } else {
        report = await diagnoseUrls(urls, { probeBots, userAgent, crawlieRawPath, crawlieBin, ssrRenderer });
      }
      const saved = store.save(report);
      const meta = reportMeta(saved);
      console.error(
        `[audit] mode=${mode} pages=${meta.pageCount} issues=${meta.issueCount} folded=${meta.mutedCount} id=${saved.id}`,
      );
      return c.json(saved);
    } catch (err) {
      return c.json({ error: err instanceof Error ? err.message : String(err) }, 500);
    }
  });

  app.get("/api/reports", (c) => c.json({ reports: store.list() }));

  app.get("/api/reports/diff", (c) => {
    const from = c.req.query("from") ?? "";
    const to = c.req.query("to") ?? "";
    if (!from || !to) return c.json({ error: "from and to are required" }, 400);
    const diff = store.diff(from, to);
    if (!diff) return c.json({ error: "report not found" }, 404);
    return c.json(diff);
  });

  app.get("/api/reports/:id/export", (c) => {
    const report = store.load(c.req.param("id"));
    if (!report) return c.json({ error: "report not found" }, 404);
    const format = c.req.query("format") ?? "md";
    let body: string;
    let contentType: string;
    let ext: string;
    if (format === "json") {
      body = diagnosisToJson(report);
      contentType = "application/json; charset=utf-8";
      ext = "json";
    } else if (format === "csv") {
      body = diagnosisToCsv(report);
      contentType = "text/csv; charset=utf-8";
      ext = "csv";
    } else {
      body = diagnosisToMarkdown(report);
      contentType = "text/markdown; charset=utf-8";
      ext = "md";
    }
    return new Response(body, {
      headers: {
        "Content-Type": contentType,
        "Content-Disposition": `attachment; filename="argus-report-${report.id ?? "report"}.${ext}"`,
      },
    });
  });

  app.get("/api/reports/:id", (c) => {
    const report = store.load(c.req.param("id"));
    if (!report) return c.json({ error: "report not found" }, 404);
    return c.json(report);
  });

  app.delete("/api/reports/:id", (c) => {
    const ok = store.remove(c.req.param("id"));
    if (!ok) return c.json({ error: "report not found" }, 404);
    return c.json({ ok: true });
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

export function startServer(port = 4317, host = "127.0.0.1", config: ServerConfig = {}) {
  const app = createApp(config);
  return serve({ fetch: app.fetch, port, hostname: host }, (info) => {
    console.log(`argus server running at http://${host}:${info.port}`);
  });
}
