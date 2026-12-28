import type { DiagnosisReport, ReportDiff, ReportMeta, RunPayload } from "./types";

async function parse<T>(resp: Response): Promise<T> {
  const data = await resp.json().catch(() => ({}));
  if (!resp.ok) {
    const msg = (data as { error?: string }).error ?? `HTTP ${resp.status}`;
    throw new Error(msg);
  }
  return data as T;
}

export async function getHealth(): Promise<{ ok: boolean; name?: string; version?: string }> {
  return parse<{ ok: boolean; name?: string; version?: string }>(await fetch("/api/health"));
}

export async function runAudit(payload: RunPayload): Promise<DiagnosisReport> {
  const resp = await fetch("/api/audits", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  return parse<DiagnosisReport>(resp);
}

export async function listReports(): Promise<ReportMeta[]> {
  const data = await parse<{ reports: ReportMeta[] }>(await fetch("/api/reports"));
  return data.reports ?? [];
}

export async function loadReport(id: string): Promise<DiagnosisReport> {
  return parse<DiagnosisReport>(await fetch(`/api/reports/${encodeURIComponent(id)}`));
}

export async function deleteReport(id: string): Promise<void> {
  await parse<unknown>(await fetch(`/api/reports/${encodeURIComponent(id)}`, { method: "DELETE" }));
}

export async function diffReports(from: string, to: string): Promise<ReportDiff> {
  const params = new URLSearchParams({ from, to });
  return parse<ReportDiff>(await fetch(`/api/reports/diff?${params.toString()}`));
}

export function exportUrl(id: string, format: "md" | "json" | "csv"): string {
  return `/api/reports/${encodeURIComponent(id)}/export?format=${format}`;
}
