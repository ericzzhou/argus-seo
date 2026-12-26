import { useEffect, useState, type MouseEvent } from "react";
import type { DiagnosisReport, ReportDiff, ReportMeta } from "../types";
import { deleteReport, diffReports, listReports, loadReport } from "../api";
import { fmtTime, shortUrl } from "../format";
import { IconCompare, IconHistory, IconTrash } from "../icons";

export function ReportsView({
  onOpen,
  onStart,
}: {
  onOpen: (r: DiagnosisReport) => void;
  onStart: () => void;
}) {
  const [reports, setReports] = useState<ReportMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [diff, setDiff] = useState<ReportDiff | null>(null);
  const [diffing, setDiffing] = useState(false);

  async function refresh() {
    try {
      setReports(await listReports());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setReports([]);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function open(id: string) {
    try {
      onOpen(await loadReport(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(e: MouseEvent, id: string) {
    e.stopPropagation();
    try {
      await deleteReport(id);
      setSelected((s) => s.filter((x) => x !== id));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function toggleCompare() {
    setCompare((c) => !c);
    setSelected([]);
    setDiff(null);
  }

  function rowClick(id: string) {
    if (!compare) {
      void open(id);
      return;
    }
    setDiff(null);
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-2)));
  }

  async function runDiff() {
    if (!reports || selected.length !== 2) return;
    const pair = reports.filter((r) => selected.includes(r.id)).sort((a, b) => a.savedAt - b.savedAt);
    setDiffing(true);
    try {
      setDiff(await diffReports(pair[0].id, pair[1].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDiffing(false);
    }
  }

  const canDiff = selected.length === 2;

  return (
    <div>
      <div className="result-bar">
        <div className="result-heading">
          <h1 className="result-title">历史报告</h1>
          <p className="result-sub">每次诊断会自动保存在本机，方便回看和前后对比</p>
        </div>
        <div className="result-actions">
          {reports && reports.length >= 2 && (
            <button className={`btn${compare ? " primary" : ""}`} onClick={toggleCompare}>
              <IconCompare size={15} /> {compare ? "取消对比" : "对比"}
            </button>
          )}
          <button className="btn" onClick={onStart}>
            新建检查
          </button>
        </div>
      </div>

      {error && <p className="error-text">{error}</p>}

      {compare && (
        <div className="compare-bar card">
          <span className="muted">
            {canDiff ? "已选择两份报告，按要求时间顺序对比（旧 → 新）。" : `选择两份报告进行对比（${selected.length}/2）`}
          </span>
          <button className="btn primary" disabled={!canDiff || diffing} onClick={runDiff}>
            {diffing ? "对比中…" : "开始对比"}
          </button>
        </div>
      )}

      {diff && <DiffPanel diff={diff} onClose={() => setDiff(null)} />}

      {reports === null ? (
        <div className="card empty-card">加载中…</div>
      ) : reports.length === 0 ? (
        <div className="card empty-card">
          <IconHistory size={26} />
          <p className="empty-title">还没有历史报告</p>
          <p className="muted">检查一个页面后会自动保存，之后就能在这里回看或对比。</p>
        </div>
      ) : (
        <div className="report-list card">
          {reports.map((r) => {
            const sel = selected.includes(r.id);
            const first = r.urls[0] ? shortUrl(r.urls[0]) : "未知 URL";
            return (
              <div
                key={r.id}
                className={`report-row${compare ? " compare" : ""}${sel ? " selected" : ""}`}
                onClick={() => rowClick(r.id)}
              >
                {compare && (
                  <span className={`select-dot${sel ? " on" : ""}`} aria-hidden>
                    {sel ? "✓" : ""}
                  </span>
                )}
                <div className="report-main">
                  <span className="report-url mono" title={r.urls[0]}>{first}</span>
                  <span className="report-sub">
                    {fmtTime(r.savedAt)}
                    {r.urls.length > 1 ? ` · ${r.urls.length} 个 URL` : ""} · {r.pageCount} 个页面 · {r.issueCount} 个问题
                  </span>
                </div>
                <div className="report-badges">
                  {r.errorPages > 0 && <span className="badge error">{r.errorPages} 需修复</span>}
                  {r.warnPages + r.advicePages > 0 && (
                    <span className="badge warn">{r.warnPages + r.advicePages} 有建议</span>
                  )}
                  {r.passPages > 0 && <span className="badge pass">{r.passPages} 通过</span>}
                </div>
                {!compare && (
                  <button className="icon-btn" title="删除" onClick={(e) => remove(e, r.id)}>
                    <IconTrash size={15} />
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}

function DiffPanel({ diff, onClose }: { diff: ReportDiff; onClose: () => void }) {
  return (
    <div className="card diff-panel">
      <div className="row-between">
        <h2 className="section-title">对比结果</h2>
        <button className="btn small" onClick={onClose}>
          关闭
        </button>
      </div>
      {diff.pagesAdded.length > 0 && (
        <p className="diff-note">新增页面：{diff.pagesAdded.map(shortUrl).join("、")}</p>
      )}
      {diff.pagesRemoved.length > 0 && (
        <p className="diff-note">移除页面：{diff.pagesRemoved.map(shortUrl).join("、")}</p>
      )}
      {diff.pages.map((p) => (
        <div key={p.url} className="diff-page">
          <div className="diff-head">
            <span className="mono">{shortUrl(p.url)}</span>
            <span className={p.verdictChanged ? "diff-verdict changed" : "diff-verdict"}>
              {p.verdictBefore} → {p.verdictAfter}
            </span>
          </div>
          {p.fixed.length > 0 && (
            <div className="diff-row">
              <span className="diff-label fixed">已修复</span>
              <div className="chips">
                {p.fixed.map((i, idx) => (
                  <span className="chip" key={idx}>
                    ✓ {i.title}
                  </span>
                ))}
              </div>
            </div>
          )}
          {p.added.length > 0 && (
            <div className="diff-row">
              <span className="diff-label added">新增</span>
              <div className="chips">
                {p.added.map((i, idx) => (
                  <span className={`chip ${i.level === "error" ? "danger" : "warning"}`} key={idx}>
                    ! {i.title}
                  </span>
                ))}
              </div>
            </div>
          )}
          <div className="diff-row">
            <span className="diff-label">未变</span>
            <span className="muted">{p.unchanged.length} 项</span>
          </div>
        </div>
      ))}
    </div>
  );
}
