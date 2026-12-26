import { useEffect, useState } from "react";

const TIPS = [
  "正在通过 crawlie 抓取原始 HTML 并跑通用规则……",
  "检查 TDK、H1、canonical、robots、结构化数据……",
  "外链会复核一次，避免把反爬误报成失效……",
  "低优先提示会自动折叠，不让噪音盖住结论……",
];

export function RunningView({ target, startedAt }: { target: string; startedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const tip = TIPS[Math.floor(sec / 4) % TIPS.length];

  return (
    <div className="running">
      <div className="spinner" aria-hidden />
      <h1>正在检查</h1>
      <p className="running-target mono">{target}</p>
      <p className="running-tip">{tip}</p>
      <p className="running-time">已用 {sec} 秒 · 单页通常 10–40 秒，整站爬取会更久</p>
    </div>
  );
}
