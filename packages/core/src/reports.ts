// 报告存储（本地文件）：保存每次诊断结果，支持列表、加载、删除和前后对比。

import { existsSync, mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import type { DiagnosisReport, ReportDiff, ReportDiffPage, ReportMeta } from "./types.js";

const ID_RE = /^[a-zA-Z0-9_-]+$/;

export function newReportId(now = Date.now()): string {
  const d = new Date(now);
  const p = (n: number) => String(n).padStart(2, "0");
  const stamp = `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
  return `${stamp}-${Math.random().toString(36).slice(2, 6)}`;
}

export function reportMeta(report: DiagnosisReport): ReportMeta {
  const pages = report.pages ?? [];
  const parsed = Date.parse(report.generatedAt);
  return {
    id: report.id ?? "",
    savedAt: report.savedAt ?? (Number.isFinite(parsed) ? parsed : Date.now()),
    urls: pages.map((p) => p.url),
    pageCount: pages.length,
    errorPages: pages.filter((p) => p.verdictLevel === "error").length,
    warnPages: pages.filter((p) => p.verdictLevel === "warn").length,
    advicePages: pages.filter((p) => p.verdictLevel === "advice").length,
    passPages: pages.filter((p) => p.verdictLevel === "pass").length,
    issueCount: pages.reduce((n, p) => n + p.issues.length, 0),
    mutedCount: pages.reduce((n, p) => n + p.mutedCount, 0),
  };
}

export function diffReports(before: DiagnosisReport, after: DiagnosisReport): ReportDiff {
  const beforePages = new Map(before.pages.map((p) => [p.url, p]));
  const afterPages = new Map(after.pages.map((p) => [p.url, p]));

  const pagesAdded = after.pages.filter((p) => !beforePages.has(p.url)).map((p) => p.url);
  const pagesRemoved = before.pages.filter((p) => !afterPages.has(p.url)).map((p) => p.url);

  const pages: ReportDiffPage[] = [];
  for (const bp of before.pages) {
    const ap = afterPages.get(bp.url);
    if (!ap) continue;
    const beforeTitles = new Set(bp.issues.map((i) => i.title));
    const afterTitles = new Set(ap.issues.map((i) => i.title));
    pages.push({
      url: bp.url,
      verdictBefore: bp.verdict,
      verdictAfter: ap.verdict,
      verdictChanged: bp.verdict !== ap.verdict,
      fixed: bp.issues.filter((i) => !afterTitles.has(i.title)),
      added: ap.issues.filter((i) => !beforeTitles.has(i.title)),
      unchanged: ap.issues.filter((i) => beforeTitles.has(i.title)),
    });
  }

  return {
    from: { id: before.id ?? "", savedAt: before.savedAt ?? 0 },
    to: { id: after.id ?? "", savedAt: after.savedAt ?? 0 },
    pagesAdded,
    pagesRemoved,
    pages,
  };
}

export class ReportStore {
  constructor(private readonly dir: string) {}

  private fileOf(id: string): string {
    return path.join(this.dir, `${id}.json`);
  }

  private validId(id: string): boolean {
    return ID_RE.test(id) && !id.includes("..");
  }

  save(report: DiagnosisReport): DiagnosisReport {
    mkdirSync(this.dir, { recursive: true });
    const id = newReportId();
    const saved: DiagnosisReport = { ...report, id, savedAt: Date.now() };
    writeFileSync(this.fileOf(id), JSON.stringify(saved, null, 2), "utf8");
    return saved;
  }

  load(id: string): DiagnosisReport | null {
    if (!this.validId(id)) return null;
    const file = this.fileOf(id);
    if (!existsSync(file)) return null;
    try {
      return JSON.parse(readFileSync(file, "utf8")) as DiagnosisReport;
    } catch {
      return null;
    }
  }

  remove(id: string): boolean {
    if (!this.validId(id)) return false;
    const file = this.fileOf(id);
    if (!existsSync(file)) return false;
    try {
      unlinkSync(file);
      return true;
    } catch {
      return false;
    }
  }

  list(): ReportMeta[] {
    if (!existsSync(this.dir)) return [];
    let names: string[] = [];
    try {
      names = readdirSync(this.dir);
    } catch {
      return [];
    }
    const metas: ReportMeta[] = [];
    for (const name of names) {
      if (!name.endsWith(".json")) continue;
      const id = name.slice(0, -5);
      const report = this.load(id);
      if (!report) continue;
      const meta = reportMeta(report);
      if (!meta.id) meta.id = id;
      metas.push(meta);
    }
    return metas.sort((a, b) => b.savedAt - a.savedAt);
  }

  diff(fromId: string, toId: string): ReportDiff | null {
    const before = this.load(fromId);
    const after = this.load(toId);
    if (!before || !after) return null;
    return diffReports(before, after);
  }
}
