import type { AuditResult, Finding } from "./types.js";
import { RULE_META } from "./rules.js";

function esc(v: unknown): string {
  return String(v ?? "").replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

export function toCsv(results: AuditResult[]): string {
  const header = ["url", "page_type", "rule_id", "severity", "passed", "evidence", "suggestion"];
  const rows = results.flatMap((r) =>
    r.findings.map((f) =>
      [
        r.summary.url, r.summary.pageType, f.rule_id, f.severity,
        String(f.passed), f.evidence, f.suggestion,
      ]
        .map((v) => `"${String(v).replace(/"/g, '""')}"`)
        .join(","),
    ),
  );
  return [header.join(","), ...rows].join("\n");
}

export function toMarkdown(results: AuditResult[]): string {
  const lines: string[] = [];
  lines.push("# SEO 技术检查报告", "", `- 生成时间：${new Date().toLocaleString("zh-CN")}`, `- 检查 URL：${results.length}`, "");
  lines.push("## 页面总览", "");
  lines.push("| URL | 类型 | HTTP | 跳转 | Title | H1 | Meta | Canonical | 商品卡片 | JSON-LD | ERROR | WARN | 结论 |");
  lines.push("|---|---|---:|---:|---|---:|---:|---|---:|---:|---:|---:|---|");
  for (const r of results) {
    const s = r.summary;
    lines.push(`| ${esc(s.url)} | ${esc(s.pageType)} | ${s.status} | ${s.hops} | ${esc(s.title.slice(0, 45))} | ${s.h1} | ${s.metaLen} | ${esc(s.canonical.slice(0, 60))} | ${s.cards} | ${s.jsonld} | ${s.errors} | ${s.warnings} | ${esc(s.conclusion)} |`);
  }
  lines.push("");
  const paginated = results.filter((r) => r.pagination?.checked);
  if (paginated.length > 0) {
    lines.push("## 分页验证", "");
    lines.push("| URL | 分页页码 | 第 2 页 URL | HTTP | Title | Meta | H1 | Canonical | JSON-LD | 商品数 | 内容变化 |");
    lines.push("|---|---|---|---:|---|---:|---:|---|---:|---:|---|");
    for (const r of paginated) {
      const p = r.pagination!;
      lines.push(`| ${esc(r.summary.url)} | ${esc(JSON.stringify(p.pageNumbers))} | ${esc(p.page2Url ?? "")} | ${p.page2Status ?? 0} | ${esc((p.page2Title ?? "").slice(0, 50))} | ${p.page2MetaDescriptionLen ?? 0} | ${p.page2H1Count ?? 0} | ${esc((p.page2Canonical ?? "").slice(0, 80))} | ${p.page2JsonLdCount ?? 0} | ${p.page2CardCount ?? 0} | ${p.page2ItemsChanged ?? false} |`);
    }
    lines.push("");
  }
  const withVariants = results.filter((r) => (r.variants?.length ?? 0) > 0);
  if (withVariants.length > 0) {
    lines.push("## 变种 URL 验证", "");
    lines.push("| URL | 变种 | HTTP | TDK/H1 | meta robots | canonical | og:url | JSON-LD | 分页 |");
    lines.push("|---|---|---:|---|---|---|---|---|---|");
    for (const r of withVariants) {
      for (const v of r.variants ?? []) {
        const tdkOk = v.titleSame && v.metaDescriptionSame && v.h1Same;
        const pagOk = v.paginationChecked ? v.paginationSame : true;
        lines.push(`| ${esc(r.summary.url)} | ${esc(v.label)} | ${v.status} | ${tdkOk ? "一致" : "不一致"} | ${v.metaRobotsSame ? "一致" : `不一致(${esc(v.metaRobots || "空")})`} | ${esc(v.canonical || "空")} | ${esc(v.ogUrl || "空")} | ${v.jsonLdSame ? "一致" : `不一致/跟踪参数=${v.jsonLdTracking}`} | ${v.paginationChecked ? (pagOk ? "一致" : "不一致") : "-"} |`);
      }
    }
    lines.push("");
  }
  const failed = results.flatMap((r) => r.findings.filter((f) => !f.passed).map((f) => ({ ...f, url: r.summary.url, pageType: r.summary.pageType })));
  for (const sev of ["ERROR", "WARN", "INFO"] as const) {
    const items = failed.filter((f) => f.severity === sev);
    if (items.length === 0) continue;
    lines.push(`## ${sev} 问题（${items.length}）`, "");
    const groups = new Map<string, typeof items>();
    for (const item of items) {
      const list = groups.get(item.rule_id) ?? [];
      list.push(item);
      groups.set(item.rule_id, list);
    }
    for (const [ruleId, group] of groups) {
      const meta = RULE_META[ruleId];
      const first = group[0];
      lines.push(`### ${ruleId} ${first.title ?? meta?.title ?? ruleId}（${group.length} 条）`, "");
      lines.push(`- 建议：${first.suggestion ?? meta?.suggestion ?? "请人工复核"}`);
      lines.push("");
      for (const f of group.slice(0, 40)) lines.push(`- \`${f.url}\` (${f.pageType})：${f.evidence.slice(0, 300)}`);
      if (group.length > 40) lines.push(`- ... 另有 ${group.length - 40} 条`);
      lines.push("");
    }
  }
  if (failed.length === 0) lines.push("## 问题明细", "", "未发现 ERROR/WARN/INFO 问题。", "");
  return lines.join("\n");
}

export function toJson(results: AuditResult[]): string {
  return JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2);
}
