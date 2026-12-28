// JSON-LD 字段级检查（通用规则）：crawlie 的 JSON 不含 JSON-LD 原文，这里自己抓原始 HTML 补充。
// 检查三类问题：
// 1. 每个独立 JSON-LD script block 顶层缺 @context
// 2. JSON-LD 中的 URL 带跟踪 / 排序参数（track、utm_*、sort 等）
// 3. JSON-LD 的 image / logo 不是绝对 https 地址（相对路径或 http://）

import type { DiagnosisIssue } from "./types.js";

const RAW_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

const TRACKING_KEYS = new Set([
  "track",
  "fbclid",
  "gclid",
  "msclkid",
  "igshid",
  "yclid",
  "_ga",
  "sort",
  "sort_by",
  "set_sorts",
]);

export function isTrackingParam(key: string): boolean {
  const k = key.toLowerCase();
  return k.startsWith("utm_") || TRACKING_KEYS.has(k);
}

export interface JsonLdCheckResult {
  checked: boolean;
  issues: DiagnosisIssue[];
}

interface ParsedBlock {
  data: unknown;
}

/** 从原始 HTML 中提取可解析的 application/ld+json block。 */
export function extractJsonLdBlocks(html: string): ParsedBlock[] {
  const blocks: ParsedBlock[] = [];
  const re = /<script\b([^>]*)>([\s\S]*?)<\/script>/gi;
  let m: RegExpExecArray | null;
  while ((m = re.exec(html)) !== null) {
    const attrs = m[1] ?? "";
    if (!/type\s*=\s*["']?application\/ld\+json/i.test(attrs)) continue;
    const raw = (m[2] ?? "").trim();
    if (!raw) continue;
    try {
      blocks.push({ data: JSON.parse(raw) });
    } catch {
      // 解析失败交给 crawlie 的 structured-data-invalid / invalidJsonld 处理
    }
  }
  return blocks;
}

function typeLabel(data: unknown): string {
  if (Array.isArray(data)) {
    const first = data.find((v) => v && typeof v === "object") as Record<string, unknown> | undefined;
    return typeof first?.["@type"] === "string" ? (first["@type"] as string) : "数组 block";
  }
  if (data && typeof data === "object") {
    const t = (data as Record<string, unknown>)["@type"];
    if (typeof t === "string") return t;
    if (Array.isArray(t)) return t.filter((x): x is string => typeof x === "string").join("/");
  }
  return "未知类型";
}

function hasContext(data: unknown): boolean {
  if (Array.isArray(data)) return data.some((item) => hasContext(item));
  if (data && typeof data === "object") {
    const ctx = (data as Record<string, unknown>)["@context"];
    if (typeof ctx === "string" && ctx.trim()) return true;
    if (ctx && typeof ctx === "object") return true;
  }
  return false;
}

function collectImageCandidates(v: unknown, out: string[]): void {
  if (typeof v === "string") {
    out.push(v);
    return;
  }
  if (Array.isArray(v)) {
    for (const x of v) collectImageCandidates(x, out);
    return;
  }
  if (v && typeof v === "object") {
    const o = v as Record<string, unknown>;
    for (const k of ["url", "contentUrl", "@id"]) {
      const uv = o[k];
      if (typeof uv === "string") out.push(uv);
      else if (Array.isArray(uv) || (uv && typeof uv === "object")) collectImageCandidates(uv, out);
    }
  }
}

function classifyImage(value: string): "relative" | "http" | null {
  const v = value.trim();
  if (!v) return null;
  if (/^https:\/\//i.test(v)) return null;
  if (/^http:\/\//i.test(v)) return "http";
  if (v.startsWith("//")) return "relative";
  if (/^[a-z][a-z0-9+.-]*:/i.test(v)) return null; // data: 等其它协议不在此规则范围
  return "relative";
}

interface ImageHit {
  path: string;
  value: string;
  kind: "relative" | "http";
}

interface UrlHit {
  path: string;
  value: string;
  params: string[];
}

function walk(
  value: unknown,
  path: string,
  visit: (key: string, value: unknown, path: string) => void,
): void {
  if (Array.isArray(value)) {
    value.forEach((v, i) => walk(v, `${path}[${i}]`, visit));
    return;
  }
  if (value && typeof value === "object") {
    for (const [k, v] of Object.entries(value)) {
      const childPath = path ? `${path}.${k}` : k;
      visit(k, v, childPath);
      walk(v, childPath, visit);
    }
  }
}

function checkBlocks(blocks: ParsedBlock[]): DiagnosisIssue[] {
  const missingContext: string[] = [];
  const imageHits: ImageHit[] = [];
  const urlHits: UrlHit[] = [];
  const seenImage = new Set<string>();
  const seenUrl = new Set<string>();

  for (const block of blocks) {
    if (!hasContext(block.data)) missingContext.push(typeLabel(block.data));

    walk(block.data, "", (key, value, path) => {
      const k = key.toLowerCase();
      if (k === "image" || k === "logo" || k === "imageurl") {
        const candidates: string[] = [];
        collectImageCandidates(value, candidates);
        for (const c of candidates) {
          const kind = classifyImage(c);
          if (!kind) continue;
          const dedupe = `${kind}|${c}`;
          if (seenImage.has(dedupe)) continue;
          seenImage.add(dedupe);
          imageHits.push({ path, value: c, kind });
        }
      }
      if (typeof value === "string" && (k === "url" || k === "@id" || k === "item")) {
        const v = value.trim();
        if (!/^https?:\/\//i.test(v)) return;
        try {
          const u = new URL(v);
          const params = [...new Set([...u.searchParams.keys()])].filter(isTrackingParam);
          if (params.length === 0) return;
          const dedupe = `${path}|${v}`;
          if (seenUrl.has(dedupe)) return;
          seenUrl.add(dedupe);
          urlHits.push({ path, value: v, params });
        } catch {
          /* ignore malformed URL */
        }
      }
    });
  }

  const issues: DiagnosisIssue[] = [];
  if (missingContext.length > 0) {
    issues.push({
      level: "error",
      title: `JSON-LD 缺少 @context（${missingContext.length} 个 block）`,
      evidence: [...new Set(missingContext)]
        .slice(0, 5)
        .map((t) => `${t} block 顶层没有 @context`),
      fix: "每个独立的 JSON-LD script block 顶层都要有 @context: https://schema.org",
    });
  }
  if (urlHits.length > 0) {
    issues.push({
      level: "error",
      title: `结构化数据 URL 带跟踪/排序参数（${urlHits.length} 处）`,
      evidence: urlHits.slice(0, 5).map((h) => `${h.path}: ${h.value}`),
      fix: "JSON-LD 中的 URL 使用干净规范 URL，去掉 track、utm_*、sort 等参数",
    });
  }
  if (imageHits.length > 0) {
    issues.push({
      level: "error",
      title: `结构化数据图片不是绝对 https 地址（${imageHits.length} 处）`,
      evidence: imageHits
        .slice(0, 5)
        .map((h) => `${h.path}: ${h.value}（${h.kind === "http" ? "http" : "相对路径"}）`),
      fix: "JSON-LD 的 image、logo 使用绝对 https 地址，不要用相对路径或 http://",
    });
  }
  return issues;
}

export async function checkPageJsonLd(url: string, userAgent?: string): Promise<JsonLdCheckResult> {
  let html: string;
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "user-agent": userAgent?.trim() || RAW_UA, accept: "text/html,*/*" },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) return { checked: false, issues: [] };
    html = await res.text();
  } catch {
    return { checked: false, issues: [] };
  }
  const blocks = extractJsonLdBlocks(html);
  if (blocks.length === 0) return { checked: false, issues: [] };
  return { checked: true, issues: checkBlocks(blocks) };
}
