import { useState, type FormEvent } from "react";
import type { RunPayload } from "../types";
import { getSettings } from "../settings";
import { IconArrowRight, Toggle } from "../icons";

type Mode = "page" | "list" | "crawl";

const MODES: Array<{ id: Mode; label: string; hint: string; placeholder: string }> = [
  { id: "page", label: "单页", hint: "诊断一个页面", placeholder: "https://www.yami.com/us/en/collections/k-beauty" },
  {
    id: "list",
    label: "URL 列表",
    hint: "批量诊断，一行一个；可以贴带 utm / track / sort 的变种 URL",
    placeholder: "https://www.yami.com/us/en/p/...\nhttps://www.yami.com/us/en/p/...?utm_source=google&utm_medium=cpc",
  },
  { id: "crawl", label: "整站爬取", hint: "从一个入口 URL 爬取站内页面并诊断", placeholder: "https://www.yami.com/us/en/collections/k-beauty" },
];

export function StartView({ onStart, initial }: { onStart: (p: RunPayload) => void; initial?: RunPayload | null }) {
  const settings = getSettings();
  const [mode, setMode] = useState<Mode>(
    initial?.mode === "crawl" ? "crawl" : initial && initial.urls.length > 1 ? "list" : "page",
  );
  const [url, setUrl] = useState(initial?.urls[0] ?? "");
  const [list, setList] = useState(initial && initial.urls.length > 1 ? initial.urls.join("\n") : "");
  const [probeBots, setProbeBots] = useState(initial?.probeBots ?? settings.probeBots);
  const [maxPages, setMaxPages] = useState(initial?.maxPages ?? settings.maxPages);
  const [maxDepth, setMaxDepth] = useState(initial?.maxDepth ?? settings.maxDepth);
  const [render, setRender] = useState(initial?.render ?? settings.render);
  const [checkExternal, setCheckExternal] = useState(initial?.checkExternal ?? settings.checkExternal);
  const [error, setError] = useState<string | null>(null);

  const active = MODES.find((m) => m.id === mode)!;

  const normalize = (u: string) => {
    const t = u.trim();
    if (!t) return "";
    return /^https?:\/\//i.test(t) ? t : `https://${t}`;
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "list") {
      const urls = list.split(/\r?\n/).map(normalize).filter(Boolean);
      if (urls.length === 0) {
        setError("请至少输入一个 URL");
        return;
      }
      setError(null);
      onStart({ urls: [...new Set(urls)], mode: "audit", probeBots });
      return;
    }
    const u = normalize(url);
    if (!u) {
      setError("请输入 URL");
      return;
    }
    setError(null);
    if (mode === "crawl") {
      onStart({ urls: [u], mode: "crawl", probeBots, maxPages, maxDepth, render, checkExternal });
    } else {
      onStart({ urls: [u], mode: "audit", probeBots });
    }
  }

  return (
    <div className="hero">
      <span className="eyebrow">通用 SEO 诊断</span>
      <h1>输入 URL，拿到结论。</h1>
      <p className="hero-sub">
        crawlie 负责抓取和通用检查，Argus 把结果整理成中文诊断：结论 → 需要关注 → 已通过。
      </p>

      <form className="start-card" onSubmit={submit}>
        <div className="segmented" role="tablist">
          {MODES.map((m) => (
            <button
              type="button"
              key={m.id}
              className={mode === m.id ? "on" : ""}
              onClick={() => setMode(m.id)}
            >
              {m.label}
            </button>
          ))}
        </div>
        <p className="mode-hint">{active.hint}</p>

        {mode === "list" ? (
          <textarea
            className="input mono textarea"
            placeholder={active.placeholder}
            value={list}
            onChange={(e) => setList(e.target.value)}
            rows={5}
          />
        ) : (
          <div className="url-field">
            <input
              className="input mono"
              placeholder={active.placeholder}
              value={url}
              autoFocus
              onChange={(e) => setUrl(e.target.value)}
            />
            <button className="btn primary start-btn" type="submit">
              {mode === "crawl" ? "开始爬取" : "开始诊断"} <IconArrowRight size={15} />
            </button>
          </div>
        )}

        <details className="advanced">
          <summary>高级选项</summary>
          <div className="adv-grid">
            <Toggle
              label="AI 爬虫探测"
              hint="用 GPTBot 等 UA 额外请求一次，查看是否被 WAF 拦截"
              on={probeBots}
              onChange={setProbeBots}
            />
            {mode === "crawl" && (
              <>
                <div className="field">
                  <label htmlFor="max-pages">最大页面数</label>
                  <input
                    id="max-pages"
                    className="input mono"
                    type="number"
                    min={1}
                    max={200}
                    value={maxPages}
                    onChange={(e) => setMaxPages(Math.max(1, Math.min(200, Number(e.target.value) || 1)))}
                  />
                </div>
                <div className="field">
                  <label htmlFor="max-depth">最大点击深度</label>
                  <input
                    id="max-depth"
                    className="input mono"
                    type="number"
                    min={1}
                    max={10}
                    value={maxDepth}
                    onChange={(e) => setMaxDepth(Math.max(1, Math.min(10, Number(e.target.value) || 1)))}
                  />
                </div>
                <Toggle
                  label="渲染 JS"
                  hint="用本机 headless Chrome 渲染后再检查，较慢"
                  on={render}
                  onChange={setRender}
                />
                <Toggle
                  label="检查外链"
                  hint="对外链做 HEAD 检查，较慢"
                  on={checkExternal}
                  onChange={setCheckExternal}
                />
              </>
            )}
          </div>
        </details>

        {mode === "list" && (
          <button className="btn primary start-btn block" type="submit">
            开始诊断 <IconArrowRight size={15} />
          </button>
        )}
        {error && <p className="error-text">{error}</p>}
      </form>
    </div>
  );
}
