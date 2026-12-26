import { useMemo, useState, type ReactNode } from "react";
import type { DiagnosisPage, DiagnosisReport, IssueLevel } from "../types";
import { exportUrl } from "../api";
import { fmtTime, shortUrl } from "../format";
import { IconDownload, IconHistory, IconRefresh } from "../icons";

export const LEVEL_LABEL: Record<IssueLevel, string> = { error: "需修复", warn: "警告", advice: "建议" };
const LEVEL_ORDER: Record<IssueLevel, number> = { error: 0, warn: 1, advice: 2 };
const VERDICT_SHORT: Record<string, string> = { error: "需修复", warn: "警告", advice: "建议", pass: "通过" };

interface AggIssue {
  level: IssueLevel;
  title: string;
  fix: string;
  pages: Array<{ url: string; evidence: string[] }>;
}

function aggregateIssues(pages: DiagnosisPage[]): AggIssue[] {
  const map = new Map<string, AggIssue>();
  for (const p of pages) {
    for (const it of p.issues) {
      const key = `${it.level}|${it.title}`;
      let agg = map.get(key);
      if (!agg) {
        agg = { level: it.level, title: it.title, fix: it.fix, pages: [] };
        map.set(key, agg);
      }
      agg.pages.push({ url: p.url, evidence: it.evidence });
    }
  }
  return [...map.values()].sort(
    (a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.pages.length - a.pages.length,
  );
}

type Tab = "overview" | "issues" | "pages";

export function ResultsView({
  report,
  onRestart,
  onReports,
}: {
  report: DiagnosisReport;
  onRestart: () => void;
  onReports: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [levelFilter, setLevelFilter] = useState<IssueLevel | "all">("all");
  const [query, setQuery] = useState("");
  const [openPageUrl, setOpenPageUrl] = useState<string | null>(null);

  const pages = report.pages;
  const allIssues = useMemo(() => aggregateIssues(pages), [pages]);
  const totals = useMemo(
    () => ({
      error: pages.filter((p) => p.verdictLevel === "error").length,
      warn: pages.filter((p) => p.verdictLevel === "warn").length,
      advice: pages.filter((p) => p.verdictLevel === "advice").length,
      pass: pages.filter((p) => p.verdictLevel === "pass").length,
      issues: pages.reduce((n, p) => n + p.issues.length, 0),
      folded: pages.reduce((n, p) => n + p.mutedCount, 0),
      passedChecks: pages.reduce((n, p) => n + p.passed.length, 0),
    }),
    [pages],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allIssues
      .filter((g) => levelFilter === "all" || g.level === levelFilter)
      .filter(
        (g) =>
          !q ||
          g.title.toLowerCase().includes(q) ||
          g.fix.toLowerCase().includes(q) ||
          g.pages.some(
            (p) => p.url.toLowerCase().includes(q) || p.evidence.some((e) => e.toLowerCase().includes(q)),
          ),
      );
  }, [allIssues, levelFilter, query]);

  const openPage = (url: string) => {
    setOpenPageUrl(url);
    setTab("pages");
  };
  const page = openPageUrl ? pages.find((p) => p.url === openPageUrl) ?? null : null;

  const title = pages.length === 1 ? shortUrl(pages[0].url) : `${pages.length} 个页面`;

  return (
    <div>
      <div className="result-bar">
        <div className="result-heading">
          <h1 className="result-title" title={pages.length === 1 ? pages[0].url : title}>{title}</h1>
          <p className="result-sub">
            诊断时间：{fmtTime(report.generatedAt)}
            {report.id ? ` · 报告 ${report.id}` : ""}
          </p>
        </div>
        <div className="result-actions">
          {report.id && (
            <>
              <a className="btn" href={exportUrl(report.id, "md")}>
                <IconDownload size={15} /> MD
              </a>
              <a className="btn" href={exportUrl(report.id, "csv")}>
                CSV
              </a>
              <a className="btn" href={exportUrl(report.id, "json")}>
                JSON
              </a>
            </>
          )}
          <button className="btn" onClick={onRestart}>
            <IconRefresh size={15} /> 重新检查
          </button>
          <button className="btn" onClick={onReports}>
            <IconHistory size={15} /> 历史报告
          </button>
        </div>
      </div>

      <div className="tabs">
        <TabButton id="overview" tab={tab} set={setTab}>
          概览
        </TabButton>
        <TabButton id="issues" tab={tab} set={setTab} count={totals.issues}>
          问题
        </TabButton>
        <TabButton id="pages" tab={tab} set={setTab} count={pages.length}>
          页面
        </TabButton>
      </div>

      {tab === "overview" && (
        <div className="overview">
          <div className="stats">
            <StatCard label="页面" value={pages.length} />
            <StatCard label="需修复" value={totals.error} tone="error" />
            <StatCard label="有建议" value={totals.warn + totals.advice} tone="warn" />
            <StatCard label="通过" value={totals.pass} tone="pass" />
            <StatCard label="已通过检查" value={totals.passedChecks} />
            <StatCard label="已折叠提示" value={totals.folded} />
          </div>

          <h2 className="section-title">需要关注（{allIssues.length} 类）</h2>
          {allIssues.length === 0 ? (
            <p className="empty">没有发现需要处理的问题。</p>
          ) : (
            <div className="issue-list">
              {allIssues.slice(0, 8).map((g, i) => (
                <IssueGroupCard key={i} group={g} onOpenPage={openPage} />
              ))}
              {allIssues.length > 8 && (
                <button className="link-btn" onClick={() => setTab("issues")}>
                  查看全部 {allIssues.length} 类问题 →
                </button>
              )}
            </div>
          )}

          <h2 className="section-title">逐页结论</h2>
          <div className="page-cards">
            {pages.map((p) => (
              <button key={p.url} className="page-card" onClick={() => openPage(p.url)}>
                <span className={`badge ${p.verdictLevel}`}>{p.verdict}</span>
                <span className="page-card-url mono" title={p.url}>{shortUrl(p.url)}</span>
                <span className="page-card-meta">
                  {p.issues.length} 个问题 · 折叠 {p.mutedCount}
                </span>
              </button>
            ))}
          </div>
        </div>
      )}

      {tab === "issues" && (
        <div>
          <div className="filters">
            {(["all", "error", "warn", "advice"] as const).map((lv) => (
              <button
                key={lv}
                className={`filter-chip${levelFilter === lv ? " active" : ""}`}
                onClick={() => setLevelFilter(lv)}
              >
                {lv === "all" ? "全部" : LEVEL_LABEL[lv]}
              </button>
            ))}
            <input
              className="input search"
              placeholder="搜索问题、证据、URL…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {filtered.length === 0 ? (
            <p className="empty">没有匹配的问题。</p>
          ) : (
            <div className="issue-list">
              {filtered.map((g, i) => (
                <IssueGroupCard key={i} group={g} onOpenPage={openPage} />
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "pages" && (
        <div className="pages-layout">
          <table className="pages-table">
            <thead>
              <tr>
                <th>结论</th>
                <th>URL</th>
                <th>状态</th>
                <th>Title</th>
                <th>问题</th>
              </tr>
            </thead>
            <tbody>
              {pages.map((p) => (
                <tr
                  key={p.url}
                  className={openPageUrl === p.url ? "selected" : ""}
                  onClick={() => setOpenPageUrl(p.url)}
                >
                  <td>
                    <span className={`badge ${p.verdictLevel}`}>{VERDICT_SHORT[p.verdictLevel]}</span>
                  </td>
                  <td className="mono url-cell" title={p.url}>{shortUrl(p.url)}</td>
                  <td>{p.status}</td>
                  <td className="title-cell">{p.title || "（空）"}</td>
                  <td>{p.issues.length}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {page ? <PageDetail page={page} /> : <p className="empty">点击其中一个页面查看详情。</p>}
        </div>
      )}
    </div>
  );
}

function TabButton({
  id,
  tab,
  set,
  count,
  children,
}: {
  id: Tab;
  tab: Tab;
  set: (t: Tab) => void;
  count?: number;
  children: ReactNode;
}) {
  return (
    <button className={`tab${tab === id ? " active" : ""}`} onClick={() => set(id)}>
      {children}
      {count !== undefined && <span className="count">{count}</span>}
    </button>
  );
}

function StatCard({ label, value, tone }: { label: string; value: number; tone?: "error" | "warn" | "pass" }) {
  return (
    <div className={`stat-card${tone ? ` ${tone}` : ""}`}>
      <span className="stat-value">{value}</span>
      <span className="stat-label">{label}</span>
    </div>
  );
}

function IssueGroupCard({ group, onOpenPage }: { group: AggIssue; onOpenPage: (url: string) => void }) {
  return (
    <article className={`issue-card ${group.level}`}>
      <div className="issue-head">
        <span className={`sev ${group.level}`}>{LEVEL_LABEL[group.level]}</span>
        <span className="issue-title">{group.title}</span>
        {group.pages.length > 1 && <span className="issue-count">{group.pages.length} 个页面</span>}
      </div>
      <div className="fix">
        <span className="label">怎么改</span>
        {group.fix}
      </div>
      <ul className="issue-pages">
        {group.pages.slice(0, 6).map((pg, i) => (
          <li key={i}>
            <button className="link-btn mono" title={pg.url} onClick={() => onOpenPage(pg.url)}>
              {shortUrl(pg.url)}
            </button>
            {pg.evidence.length > 0 && <span className="issue-evidence">{pg.evidence.join("；")}</span>}
          </li>
        ))}
        {group.pages.length > 6 && <li className="muted">另有 {group.pages.length - 6} 个页面</li>}
      </ul>
    </article>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="fact">
      <span className="fact-label">{label}</span>
      <span className={`fact-value${mono ? " mono" : ""}`}>{value}</span>
    </div>
  );
}

function PageDetail({ page }: { page: DiagnosisPage }) {
  return (
    <div className="page-detail">
      <div className="detail-head">
        <h2 className="section-title mono" title={page.url}>{shortUrl(page.url)}</h2>
        <span className={`badge ${page.verdictLevel}`}>{page.verdict}</span>
      </div>
      <div className="facts">
        <Fact label="Title" value={page.title || "（空）"} />
        <Fact label="Meta Description" value={page.metaDescription || "（空）"} />
        <Fact label="H1" value={page.h1.length ? page.h1.join(" / ") : "（空）"} />
        <Fact label="Canonical" value={page.canonical || "（空）"} mono />
        <Fact label="meta robots" value={page.metaRobots || "（空）"} />
        <Fact label="HTTP" value={`${page.status}${page.hops ? ` · ${page.hops} 次跳转` : ""}`} />
        <Fact label="字数" value={String(page.wordCount)} />
        <Fact
          label="结构化数据"
          value={page.schemaTypes.length ? page.schemaTypes.join(", ") : "（无）"}
        />
      </div>

      {page.issues.length > 0 && (
        <>
          <h3 className="section-title small">需要关注（{page.issues.length}）</h3>
          <div className="issue-list">
            {page.issues.map((it, i) => (
              <article key={i} className={`issue-card ${it.level}`}>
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
        </>
      )}

      {page.passed.length > 0 && (
        <>
          <h3 className="section-title small">已通过（{page.passed.length}）</h3>
          <div className="chips">
            {page.passed.map((c, i) => (
              <span className="chip" key={i}>
                ✓ {c}
              </span>
            ))}
          </div>
        </>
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
    </div>
  );
}
