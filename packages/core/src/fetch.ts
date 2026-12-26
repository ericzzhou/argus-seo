import type { RawFetchResult } from "./types.js";

export const DEFAULT_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

export async function fetchRaw(url: string, ua = DEFAULT_UA): Promise<RawFetchResult> {
  const chain: string[] = [];
  let current = url;
  let hops = 0;
  const maxHops = 8;

  try {
    while (hops <= maxHops) {
      const resp = await fetch(current, {
        redirect: "manual",
        headers: {
          "User-Agent": ua,
          Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
        },
        signal: AbortSignal.timeout(25000),
      });
      chain.push(`${resp.status} ${current}`);
      const location = resp.headers.get("location");
      if (resp.status >= 300 && resp.status < 400 && location) {
        hops += 1;
        current = new URL(location, current).toString();
        await resp.arrayBuffer().catch(() => undefined);
        if (hops > maxHops) {
          return { ok: false, status: 0, finalUrl: current, hops, chain: chain.join(" -> "), html: "", bytes: 0, error: "TooManyRedirects" };
        }
        continue;
      }
      const buf = Buffer.from(await resp.arrayBuffer());
      const html = buf.toString("utf8");
      return {
        ok: true,
        status: resp.status,
        finalUrl: current,
        hops,
        chain: chain.join(" -> "),
        html,
        bytes: buf.length,
        contentType: resp.headers.get("content-type") ?? undefined,
      };
    }
    return { ok: false, status: 0, finalUrl: current, hops, chain: chain.join(" -> "), html: "", bytes: 0, error: "TooManyRedirects" };
  } catch (err) {
    return {
      ok: false,
      status: 0,
      finalUrl: current,
      hops,
      chain: chain.join(" -> ") || `${current}`,
      html: "",
      bytes: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function fetchRobots(url: string): Promise<{ found: boolean; disallow: string[] }> {
  const parsed = new URL(url);
  const robotsUrl = `${parsed.protocol}//${parsed.host}/robots.txt`;
  try {
    const resp = await fetch(robotsUrl, { headers: { "User-Agent": DEFAULT_UA }, signal: AbortSignal.timeout(15000) });
    if (!resp.ok) return { found: false, disallow: [] };
    const text = await resp.text();
    const disallow: string[] = [];
    let inStar = false;
    for (const line of text.split(/\r?\n/)) {
      const s = line.trim();
      if (!s || s.startsWith("#")) continue;
      if (/^user-agent:/i.test(s)) {
        inStar = s.split(":", 2)[1]?.trim() === "*";
      } else if (inStar && /^disallow:/i.test(s)) {
        const path = s.split(":", 2)[1]?.trim() ?? "";
        if (path) disallow.push(path);
      }
    }
    return { found: true, disallow };
  } catch {
    return { found: false, disallow: [] };
  }
}

export function robotsBlocks(url: string, robots: { found: boolean; disallow: string[] }): boolean {
  if (!robots.found) return false;
  const path = new URL(url).pathname || "/";
  return robots.disallow.some((rule) => {
    if (rule === "/") return true;
    if (rule.startsWith("*/")) return path.includes(rule.slice(1));
    if (rule.endsWith("*")) return path.startsWith(rule.slice(0, -1));
    return path.startsWith(rule);
  });
}
