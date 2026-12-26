import { useEffect, useState } from "react";
import type { DiagnosisReport, RunPayload } from "./types";
import { runAudit } from "./api";
import { applyTheme, currentTheme } from "./theme";
import { StartView } from "./views/StartView";
import { RunningView } from "./views/RunningView";
import { ResultsView } from "./views/ResultsView";
import { ReportsView } from "./views/ReportsView";
import { SettingsView } from "./views/SettingsView";
import { IconChevron, IconHistory, IconSearch, IconSettings } from "./icons";

type Phase =
  | { name: "start" }
  | { name: "running"; target: string; startedAt: number }
  | { name: "result"; report: DiagnosisReport }
  | { name: "reports" }
  | { name: "settings" }
  | { name: "error"; message: string };

export default function App() {
  const [phase, setPhase] = useState<Phase>({ name: "start" });
  const [lastPayload, setLastPayload] = useState<RunPayload | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("argus-sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });

  useEffect(() => {
    applyTheme(currentTheme());
  }, []);

  async function start(payload: RunPayload) {
    setLastPayload(payload);
    const target =
      payload.mode === "crawl"
        ? payload.urls[0]
        : payload.urls.length > 1
          ? `${payload.urls.length} 个 URL`
          : payload.urls[0];
    setPhase({ name: "running", target, startedAt: Date.now() });
    try {
      const report = await runAudit(payload);
      setPhase({ name: "result", report });
    } catch (err) {
      setPhase({ name: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem("argus-sidebar-collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const inAudit =
    phase.name === "start" || phase.name === "running" || phase.name === "result" || phase.name === "error";

  return (
    <div className="app">
      <aside className={`sidebar${collapsed ? " collapsed" : ""}`}>
        <button className="brand" onClick={() => setPhase({ name: "start" })} aria-label="Argus">
          <span className="brand-mark">A</span>
          {!collapsed && <span className="brand-name">Argus</span>}
        </button>
        <nav className="nav">
          <button
            className={`nav-item${inAudit ? " active" : ""}`}
            onClick={() => setPhase({ name: "start" })}
            title="新建检查"
          >
            <IconSearch />
            {!collapsed && <span>新建检查</span>}
          </button>
          <button
            className={`nav-item${phase.name === "reports" ? " active" : ""}`}
            onClick={() => setPhase({ name: "reports" })}
            title="历史报告"
          >
            <IconHistory />
            {!collapsed && <span>历史报告</span>}
          </button>
        </nav>
        <div className="nav-foot">
          <button
            className={`nav-item${phase.name === "settings" ? " active" : ""}`}
            onClick={() => setPhase({ name: "settings" })}
            title="设置"
          >
            <IconSettings />
            {!collapsed && <span>设置</span>}
          </button>
          <button className="nav-item icon-only" onClick={toggleCollapsed} title={collapsed ? "展开侧栏" : "收起侧栏"}>
            <IconChevron size={15} />
          </button>
        </div>
      </aside>

      <main className="main">
        {phase.name === "start" && <StartView onStart={start} initial={lastPayload} />}
        {phase.name === "running" && <RunningView target={phase.target} startedAt={phase.startedAt} />}
        {phase.name === "result" && (
          <ResultsView
            report={phase.report}
            onRestart={() => setPhase({ name: "start" })}
            onReports={() => setPhase({ name: "reports" })}
          />
        )}
        {phase.name === "reports" && (
          <ReportsView
            onOpen={(r) => setPhase({ name: "result", report: r })}
            onStart={() => setPhase({ name: "start" })}
          />
        )}
        {phase.name === "settings" && <SettingsView />}
        {phase.name === "error" && (
          <div className="error-view">
            <h1>检查失败</h1>
            <p className="error-msg">{phase.message}</p>
            <button className="btn primary" onClick={() => setPhase({ name: "start" })}>
              返回重试
            </button>
          </div>
        )}
      </main>
    </div>
  );
}
