import { useState } from "react";

interface DiagnosisIssue {
  level: "error" | "warn" | "advice";
  title: string;
  evidence: string[];
  fix: string;
}

interface MutedRuleCount {
  rule: string;
  count: number;
}

interface DiagnosisPage {
  url: string;
  finalUrl: string;
  status: number;
  title: string;
  canonical: string;
  metaRobots: string;
  verdict: string;
  verdictLevel: "error" | "warn" | "advice" | "pass";
  issues: DiagnosisIssue[];
  passed: string[];
  muted: MutedRuleCount[];
  mutedCount: number;
  rawIssueCount: number;
}

interface DiagnosisReport {
  generatedAt: string;
  pages: DiagnosisPage[];
  crawlieRawPath?: string;
}

const LEVEL_LABEL: Record<DiagnosisIssue["level"], string> = {
  error: "需修复",
  warn: "警告",
  advice: "建议",
};

export default function App() {
  const [url, setUrl] = useState("https://www.yami.com/us/en/story/where-to-buy-korean-skincare");
  const [loading, setLoading] = useState(false);
  const [status, setStatus] = useState("等待检查");
  const [report, setReport] = useState<DiagnosisReport | null>(null);

  async function runAudit() {
    if (!url.trim()) {
      setStatus("请输入 URL");
      return;
    }
    setLoading(true);
    setReport(null);
    setStatus("检查中（crawlie 采集 + 通用检查）...");
    try {
      const resp = await fetch("/api/audits", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim() }),
      });
      const data = await resp.json();
      if (!resp.ok) throw new Error(data.error ?? `HTTP ${resp.status}`);
      setReport(data as DiagnosisReport);
      const page = (data as DiagnosisReport).pages[0];
      setStatus(page ? `检查完成：${page.verdict}` : "检查完成");
    } catch (err) {
      setStatus(`检查失败：${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="container">
      <header className="app-header">
        <h1>Argus · SEO 诊断</h1>
        <p className="subtitle">crawlie 采集与通用检查 + 中文诊断层</p>
      </header>

      <section className="panel">
        <label className="field-label" htmlFor="url-input">页面 URL</label>
        <div className="url-row">
          <input
            id="url-input"
            data-testid="url-input"
            type="url"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !loading) void runAudit();
            }}
            placeholder="https://www.yami.com/..."
          />
          <button id="run-btn" data-testid="run-btn" type="button" onClick={runAudit} disabled={loading}>
            {loading ? "检查中..." : "检查"}
          </button>
        </div>
        <p id="status" data-testid="status" className="status">{status}</p>
      </section>

      {report?.pages.map((page) => (
        <section className="panel" key={page.url} data-testid="page-panel">
          <div className="page-head">
            <div className={`verdict verdict-${page.verdictLevel}`} data-testid="verdict">
              {page.verdict}
            </div>
            <div className="page-url">{page.url}</div>
          </div>

          {page.issues.length > 0 && (
            <div className="section">
              <h3>需要关注（{page.issues.length}）</h3>
              <div className="issues">
                {page.issues.map((it, idx) => (
                  <article key={idx} className={`issue issue-${it.level}`} data-testid={`issue-${it.level}`}>
                    <div className="issue-head">
                      <span className={`sev ${it.level}`}>{LEVEL_LABEL[it.level]}</span>
                      <span className="issue-title">{it.title}</span>
                    </div>
                    {it.evidence.length > 0 && (
                      <ul className="evidence">
                        {it.evidence.map((ev, j) => (
                          <li key={j}>{ev}</li>
                        ))}
                      </ul>
                    )}
                    <div className="fix">
                      <span className="label">怎么改</span>
                      {it.fix}
                    </div>
                  </article>
                ))}
              </div>
            </div>
          )}

          {page.passed.length > 0 && (
            <div className="section">
              <h3>已通过（{page.passed.length}）</h3>
              <div className="chips">
                {page.passed.map((c, idx) => (
                  <span className="chip" key={idx}>✓ {c}</span>
                ))}
              </div>
            </div>
          )}

          {page.mutedCount > 0 && (
            <details className="muted-details">
              <summary>已折叠的低优先提示（{page.mutedCount} 条）</summary>
              <div className="chips">
                {page.muted.map((m) => (
                  <span className="chip muted" key={m.rule}>
                    {m.rule} ×{m.count}
                  </span>
                ))}
              </div>
            </details>
          )}

          {report.crawlieRawPath && (
            <p className="raw-path">
              crawlie 原始 JSON：<code>{report.crawlieRawPath}</code>
            </p>
          )}
        </section>
      ))}
    </main>
  );
}
