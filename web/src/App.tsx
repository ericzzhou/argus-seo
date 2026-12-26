import { useMemo, useState } from "react";

interface Finding {
  rule_id: string;
  title: string;
  severity: "ERROR" | "WARN" | "INFO";
  passed: boolean;
  evidence: string;
  suggestion: string;
}

interface AuditSummary {
  url: string;
  pageType: string;
  status: number;
  hops: number;
  title: string;
  h1: number;
  metaLen: number;
  canonical: string;
  cards: number;
  jsonld: number;
  errors: number;
  warnings: number;
  conclusion: string;
}

interface BrowserRendered {
  title: string;
  h1s: Array<{ text: string; hidden: boolean }>;
  jsonldCount: number;
  jsonldTypes: string[];
  cards: number;
  productLinks: number;
}

interface BrowserResult {
  rendered: BrowserRendered;
  screenshotPath: string;
  screenshotDataUrl?: string;
}

interface PaginationInfo {
  checked: boolean;
  pageNumbers: string[];
  page2Url?: string;
  page2Status?: number;
  page2Title?: string;
  page2MetaDescriptionLen?: number;
  page2H1Count?: number;
  page2Canonical?: string;
  page2JsonLdCount?: number;
  page2JsonLdTypes?: string[];
  page2CardCount?: number;
  page2ItemsChanged?: boolean;
}

interface VariantCheck {
  label: string;
  url: string;
  status: number;
  canonical: string;
  canonicalSame: boolean;
  titleSame: boolean;
  metaDescriptionSame: boolean;
  h1Same: boolean;
  metaRobots: string;
  metaRobotsSame: boolean;
  ogUrl: string;
  ogSame: boolean;
  jsonLdCount: number;
  jsonLdSame: boolean;
  jsonLdTracking: boolean;
  paginationChecked: boolean;
  paginationSame: boolean;
  page2VariantCanonical?: string;
  page2VariantStatus?: number;
}

interface CrawlieIssue {
  rule?: string;
  title?: string;
  severity?: string;
  url?: string;
  detail?: string;
}

interface AuditResult {
  summary: AuditSummary;
  findings: Finding[];
  browser?: BrowserResult;
  pagination?: PaginationInfo;
  variants?: VariantCheck[];
  crawlieSummary?: Record<string, any>;
  crawlieAgent?: Record<string, any>;
  crawlieIssues?: CrawlieIssue[];
  crawlieRawPath?: string;
}

type Filter = "ALL" | "ERROR" | "WARN" | "INFO";

export default function App() {
  const [url, setUrl] = useState("https://www.yami.com/us/en/story/where-to-buy-korean-skincare");
  const [useBrowser, setUseBrowser] = useState(true);
  const [useCrawlie, setUseCrawlie] = useState(true);
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("等待检查");
  const [result, setResult] = useState<AuditResult | null>(null);
  const [filter, setFilter] = useState<Filter>("ALL");

  const visibleFindings = useMemo(() => {
    if (!result) return [];
    return result.findings.filter((f) => !f.passed && (filter === "ALL" || f.severity === filter));
  }, [result, filter]);

  async function runAudit() {
    if (!url.trim()) {
      setStatus("请输入 URL");
      return;
    }
    setLoading(true);
    setResult(null);
    setStatus(useBrowser ? "抓取原始 HTML + ego lite 浏览器复核中..." : "抓取原始 HTML 检查中...");
    try {
      const resp = await fetch("/api/audits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), browser: useBrowser, crawlie: useCrawlie }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error ?? `HTTP ${resp.status}`);
      setResult(data as AuditResult);
      setStatus(`检查完成：${data.summary.errors} ERROR，${data.summary.warnings} WARN`);
    } catch (err) {
      setStatus(`检查失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="container">
      <header className="app-header">
        <h1>Argus · SEO/GEO Audit</h1>
        <p className="subtitle">Node/TS Core + CLI + Web · 通用 SEO/GEO 规则 + 可加载插件 + ego lite 浏览器复核</p>
      </header>

      <section className="panel">
        <label className="field-label" htmlFor="url-input">页面 URL</label>
        <input
          id="url-input"
          data-testid="url-input"
          type="url"
          value={url}
          onChange={(e) => setUrl(e.target.value)}
          placeholder="https://www.yami.com/..."
        />
        <div className="options">
          <div className="checks">
            <label className="checkbox-label">
              <input
                id="browser-checkbox"
                data-testid="browser-checkbox"
                type="checkbox"
                checked={useBrowser}
                onChange={(e) => setUseBrowser(e.target.checked)}
              />
              <span>使用 ego lite 做浏览器复核并截图</span>
            </label>
            <label className="checkbox-label">
              <input
                id="crawlie-checkbox"
                data-testid="crawlie-checkbox"
                type="checkbox"
                checked={useCrawlie}
                onChange={(e) => setUseCrawlie(e.target.checked)}
              />
              <span>运行 crawlie 通用检查（默认开启，较慢）</span>
            </label>
          </div>
          <button id="run-btn" data-testid="run-btn" type="button" onClick={runAudit} disabled={loading}>
            {loading ? "检查中..." : "开始检查"}
          </button>
        </div>
        <p id="status" data-testid="status" className="status">{status}</p>
      </section>

      {result && (
        <>
          <section className="panel" data-testid="summary-panel">
            <div className="summary-header">
              <h2>检查结果</h2>
              <span className="badge">{result.summary.pageType}</span>
              <span className={`badge conclusion ${result.summary.conclusion === "通过" ? "ok" : "bad"}`}>
                {result.summary.conclusion}
              </span>
            </div>
            <div className="stats">
              <Stat label="HTTP" value={result.summary.status} />
              <Stat label="ERROR" value={result.summary.errors} className="error" />
              <Stat label="WARN" value={result.summary.warnings} className="warn" />
              <Stat label="商品卡片" value={result.summary.cards} />
              <Stat label="JSON-LD" value={result.summary.jsonld} />
            </div>
            <div className="meta-grid">
              <div><span className="meta-label">Title</span>{result.summary.title || "（空）"}</div>
              <div><span className="meta-label">Canonical</span>{result.summary.canonical || "（空）"}</div>
              <div><span className="meta-label">H1 数量</span>{result.summary.h1}</div>
              <div><span className="meta-label">Meta Description</span>{result.summary.metaLen} 字符</div>
            </div>
          </section>

          <section className="panel" data-testid="findings-panel">
            <h2>问题明细</h2>
            <div className="filters">
              {(["ALL", "ERROR", "WARN", "INFO"] as Filter[]).map((sev) => (
                <button
                  key={sev}
                  type="button"
                  className={`filter-btn ${filter === sev ? "active" : ""}`}
                  data-testid={`filter-${sev}`}
                  onClick={() => setFilter(sev)}
                >
                  {sev === "ALL" ? "全部" : sev}
                </button>
              ))}
            </div>
            {visibleFindings.length === 0 ? (
              <p className="empty">当前筛选条件下没有发现问题。</p>
            ) : (
              <div className="findings-list">
                {visibleFindings.map((f, idx) => (
                  <details key={`${f.rule_id}-${idx}`} className={`finding ${f.severity.toLowerCase()}`} open>
                    <summary>
                      <span className={`sev sev-${f.severity.toLowerCase()}`}>{f.severity}</span>
                      <span className="rule-id">{f.rule_id}</span>
                      <span className="rule-title">{f.title}</span>
                    </summary>
                    <div className="finding-body">
                      <div><span className="label">证据</span>{f.evidence}</div>
                      <div><span className="label">建议</span>{f.suggestion}</div>
                    </div>
                  </details>
                ))}
              </div>
            )}
          </section>

          {result.pagination?.checked && (
            <section className="panel" data-testid="pagination-panel">
              <h2>分页验证</h2>
              <div className="meta-grid">
                <div><span className="meta-label">分页页码</span>{result.pagination.pageNumbers.join(", ")}</div>
                <div><span className="meta-label">第 2 页 URL</span>{result.pagination.page2Url}</div>
                <div><span className="meta-label">第 2 页 HTTP</span>{result.pagination.page2Status}</div>
                <div><span className="meta-label">第 2 页商品数</span>{result.pagination.page2CardCount ?? 0}（内容变化：{String(result.pagination.page2ItemsChanged)}）</div>
                <div><span className="meta-label">第 2 页 Title</span>{result.pagination.page2Title || "（空）"}</div>
                <div><span className="meta-label">第 2 页 Meta Description</span>{result.pagination.page2MetaDescriptionLen ?? 0} 字符</div>
                <div><span className="meta-label">第 2 页 H1 数量</span>{result.pagination.page2H1Count ?? 0}</div>
                <div><span className="meta-label">第 2 页 Canonical</span>{result.pagination.page2Canonical || "（空）"}</div>
                <div><span className="meta-label">第 2 页 JSON-LD</span>{result.pagination.page2JsonLdCount ?? 0} 个（{(result.pagination.page2JsonLdTypes ?? []).join(", ")}）</div>
              </div>
            </section>
          )}

          {result.crawlieSummary && (
            <section className="panel" data-testid="crawlie-panel">
              <h2>crawlie 通用检查</h2>
              <div className="stats">
                <Stat label="Pages" value={Number(result.crawlieSummary.totalPages ?? 0)} />
                <Stat label="Errors" value={Number(result.crawlieSummary.errors ?? 0)} className="error" />
                <Stat label="Warnings" value={Number(result.crawlieSummary.warnings ?? 0)} className="warn" />
                <Stat label="Health" value={Number(result.crawlieSummary.healthScore ?? 0)} />
                <Stat label="GEO" value={Number(result.crawlieSummary.geoScore ?? 0)} />
              </div>
              <div className="meta-grid">
                <div><span className="meta-label">A11y / Agent</span>{String(result.crawlieSummary.a11yScore ?? "-")} / {String(result.crawlieSummary.agentScore ?? "-")}</div>
                <div><span className="meta-label">Notices</span>{String(result.crawlieSummary.notices ?? "-")}</div>
                <div><span className="meta-label">AI 爬虫</span>{Array.isArray(result.crawlieAgent?.bots) ? `${result.crawlieAgent!.bots.filter((b: any) => b.robots === "allowed").length}/${result.crawlieAgent!.bots.length} allowed` : "-"}</div>
                <div><span className="meta-label">原始 JSON</span><code>{result.crawlieRawPath || "（未保存）"}</code></div>
              </div>
              <h3>crawlie 问题（{(result.crawlieIssues ?? []).length}）</h3>
              <div className="findings-list">
                {(result.crawlieIssues ?? []).map((issue, idx) => {
                  const sev = (issue.severity || "notice").toLowerCase();
                  const sevClass = sev === "error" ? "error" : sev === "warning" ? "warn" : "info";
                  return (
                    <div key={`${issue.rule ?? "issue"}-${idx}`} className={`finding ${sevClass} crawlie-issue`}>
                      <div>
                        <span className={`sev sev-${sevClass}`}>{sev}</span>{" "}
                        <span className="rule-id">{issue.rule || "-"}</span>{" "}
                        <span className="rule-title">{issue.title || ""}</span>
                      </div>
                      {issue.detail && <div className="finding-body">{issue.detail}</div>}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {result.variants && result.variants.length > 0 && (
            <section className="panel" data-testid="variants-panel">
              <h2>变种 URL 验证</h2>
              <div className="findings-list">
                {result.variants.map((v) => {
                  const tdkOk = v.titleSame && v.metaDescriptionSame && v.h1Same;
                  const pagOk = v.paginationChecked ? v.paginationSame : true;
                  return (
                    <details key={v.label} className={`finding ${tdkOk && v.canonicalSame && v.metaRobotsSame && v.ogSame && v.jsonLdSame && pagOk ? "info" : "warn"}`} open>
                      <summary>
                        <span className="rule-id">{v.label}</span>
                        <span className="rule-title">HTTP {v.status}</span>
                      </summary>
                      <div className="finding-body">
                        <div><span className="label">URL</span>{v.url}</div>
                        <div><span className="label">TDK/H1</span>{tdkOk ? "一致" : "不一致"}</div>
                        <div><span className="label">meta robots</span>{v.metaRobotsSame ? `一致（${v.metaRobots || "空"}）` : `不一致（${v.metaRobots || "空"}）`}</div>
                        <div><span className="label">canonical</span>{v.canonicalSame ? "一致" : "不一致"}：{v.canonical || "（空）"}</div>
                        <div><span className="label">og:url</span>{v.ogSame ? "一致" : "不一致"}：{v.ogUrl || "（空）"}</div>
                        <div><span className="label">JSON-LD</span>{v.jsonLdSame ? "一致" : `不一致，含跟踪参数=${v.jsonLdTracking}`}（{v.jsonLdCount} 个）</div>
                        {v.paginationChecked && (
                          <div><span className="label">分页</span>{v.paginationSame ? "一致" : "不一致"}{v.page2VariantCanonical ? `；第 2 页 canonical=${v.page2VariantCanonical}` : ""}</div>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            </section>
          )}

          {result.browser && (
            <section className="panel" data-testid="browser-panel">
              <h2>浏览器复核</h2>
              <p className="status">
                渲染后 Title：{result.browser.rendered.title || "（空）"}；JSON-LD：{result.browser.rendered.jsonldCount}；商品卡片：{result.browser.rendered.cards}
              </p>
              {result.browser.screenshotDataUrl && (
                <img
                  id="browser-screenshot"
                  data-testid="browser-screenshot"
                  className="screenshot"
                  src={result.browser.screenshotDataUrl}
                  alt="浏览器截图"
                />
              )}
            </section>
          )}
        </>
      )}
    </main>
  );
}

function Stat({ label, value, className = "" }: { label: string; value: number; className?: string }) {
  return (
    <div className={`stat ${className}`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}
