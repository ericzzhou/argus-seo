export function shortUrl(url: string): string {
  try {
    const u = new URL(url);
    const path = u.pathname + u.search;
    return `${u.host}${path === "/" ? "" : path}`;
  } catch {
    return url;
  }
}

export function fmtTime(v: string | number): string {
  const d = typeof v === "number" ? new Date(v) : new Date(v);
  if (Number.isNaN(d.getTime())) return String(v);
  return d.toLocaleString("zh-CN", { hour12: false });
}
