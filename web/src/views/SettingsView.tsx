import { useState } from "react";
import { applyTheme, currentTheme, type Theme } from "../theme";
import { getSettings, saveSettings, type ArgusSettings } from "../settings";
import { Toggle } from "../icons";

export function SettingsView() {
  const [theme, setThemeState] = useState<Theme>(() => currentTheme());
  const [settings, setSettings] = useState<ArgusSettings>(() => getSettings());

  function changeTheme(t: Theme) {
    setThemeState(t);
    applyTheme(t);
  }

  function patch(p: Partial<ArgusSettings>) {
    const next = { ...settings, ...p };
    setSettings(next);
    saveSettings(next);
  }

  return (
    <div className="settings">
      <h1 className="result-title">设置</h1>

      <div className="card card-pad">
        <h2 className="section-title">外观</h2>
        <Toggle
          label="深色模式"
          hint="切换浅色 / 深色主题"
          on={theme === "dark"}
          onChange={(v) => changeTheme(v ? "dark" : "light")}
        />
      </div>

      <div className="card card-pad">
        <h2 className="section-title">默认检查选项</h2>
        <Toggle
          label="默认开启 AI 爬虫探测"
          hint="用 GPTBot 等 UA 额外请求一次，查看是否被 WAF 拦截"
          on={settings.probeBots}
          onChange={(v) => patch({ probeBots: v })}
        />
        <div className="field-row">
          <div className="field">
            <label htmlFor="setting-max-pages">整站最大页面数</label>
            <input
              id="setting-max-pages"
              className="input mono"
              type="number"
              min={1}
              max={200}
              value={settings.maxPages}
              onChange={(e) => patch({ maxPages: Math.max(1, Math.min(200, Number(e.target.value) || 1)) })}
            />
          </div>
          <div className="field">
            <label htmlFor="setting-max-depth">整站最大点击深度</label>
            <input
              id="setting-max-depth"
              className="input mono"
              type="number"
              min={1}
              max={10}
              value={settings.maxDepth}
              onChange={(e) => patch({ maxDepth: Math.max(1, Math.min(10, Number(e.target.value) || 1)) })}
            />
          </div>
        </div>
        <Toggle
          label="整站爬取默认渲染 JS"
          hint="用本机 headless Chrome 渲染后再检查，较慢"
          on={settings.render}
          onChange={(v) => patch({ render: v })}
        />
        <Toggle
          label="整站爬取默认检查外链"
          hint="对外链做 HEAD 检查，较慢"
          on={settings.checkExternal}
          onChange={(v) => patch({ checkExternal: v })}
        />
      </div>

      <div className="card card-pad">
        <h2 className="section-title">关于</h2>
        <p className="about-line">
          Argus 用 crawlie CLI 做采集和通用检查，再通过中文诊断层输出结论：结论 → 需要关注 → 已通过。
        </p>
        <p className="about-line muted">
          设置保存在当前浏览器本地；历史报告保存在本机 <code>out/reports/</code>。
        </p>
      </div>
    </div>
  );
}
