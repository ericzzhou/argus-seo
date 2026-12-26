#!/usr/bin/env node
// 诊断层原型：读取 crawlie 的 JSON 输出，生成中文、结论先行的 SEO 诊断报告。
// 用法：node prototype/diagnose.mjs <crawlie.json> [report.md]

import fs from "node:fs";

const [, , input, outArg] = process.argv;
if (!input) {
  console.error("用法: node prototype/diagnose.mjs <crawlie.json> [report.md]");
  process.exit(2);
}

const data = JSON.parse(fs.readFileSync(input, "utf8"));
const pages = data.pages ?? [];
const allIssues = data.issues ?? [];

// ---------------------------------------------------------------------------
// 规则策略：哪些进入主报告、哪些折叠为低优先提示、哪些直接忽略
// ---------------------------------------------------------------------------

// 默认不进入主报告的规则：安全响应头、图片细节、通用 GEO/Agent 建议、可读性等
const MUTE_RULES = new Set([
  "no-hsts",
  "no-csp",
  "no-frame-options",
  "no-content-type-options",
  "no-referrer-policy",
  "image-no-dimensions",
  "image-missing-alt",
  "image-too-heavy",
  "geo-no-llms-txt",
  "geo-no-author",
  "geo-not-answerable",
  "geo-no-semantic-html",
  "geo-thin-for-ai",
  "agent-no-markdown",
  "agent-no-content-signals",
  "agent-no-discovery",
  "readability-difficult",
  "readability-very-difficult",
  "spelling-errors",
  "thin-content",
  "slow-response",
  "protocol-relative-links",
  "large-page",
]);

function isMuted(rule) {
  return MUTE_RULES.has(rule) || rule.startsWith("a11y-");
}

const RULE_ZH = {
  "broken-link": { title: "失效外链", fix: "更新或移除返回 404/410 的链接" },
  "title-missing": { title: "缺少 Title", fix: "在页面 metadata 中补 Title" },
  "title-too-short": { title: "Title 过短", fix: "Title 建议 30–60 字符，能说清页面主题" },
  "title-too-long": { title: "Title 过长", fix: "Title 建议不超过 60 字符，避免在搜索结果中被截断" },
  "description-missing": { title: "缺少 Meta Description", fix: "补 meta description" },
  "description-too-long": { title: "Meta Description 过长", fix: "Meta Description 建议 ≤160 字符" },
  "description-too-short": { title: "Meta Description 过短", fix: "Meta Description 建议 70–160 字符" },
  "h1-missing": { title: "缺少 H1", fix: "页面应有且仅有 1 个可见 H1" },
  "h1-multiple": { title: "多个 H1", fix: "保留 1 个主 H1，其余降为 H2" },
  "noindex": { title: "页面标记了 noindex", fix: "确认是否预期；需要被收录的页面应去掉 noindex" },
  "nofollow": { title: "页面标记了 nofollow", fix: "确认是否预期" },
  "noindex-canonical-conflict": { title: "noindex 与 canonical 同时存在", fix: "noindex 页面不要再输出 canonical；无效页面建议直接返回 404" },
  "canonicalised": { title: "canonical 指向其他页面", fix: "确认规范页是否正确；可索引页应自引用" },
  "canonical-cross-host": { title: "canonical 指向其他域名", fix: "跨域名 canonical 会把权重转移出去，确认是否预期" },
  "canonical-missing": { title: "缺少 canonical", fix: "为可索引页面输出唯一 canonical" },
  "canonical-conflict": { title: "多个互相冲突的 canonical", fix: "只输出一个 canonical" },
  "canonical-multiple": { title: "多个 canonical", fix: "只输出一个 canonical" },
  "canonical-to-broken": { title: "canonical 指向失效 URL", fix: "修正 canonical 目标" },
  "canonical-to-redirect": { title: "canonical 指向重定向 URL", fix: "canonical 直接指向最终 200 地址" },
  "schema-missing-required": { title: "结构化数据缺少必填字段", fix: "补齐必填字段，否则富结果可能不通过校验" },
  "schema-missing-recommended": { title: "结构化数据缺少推荐字段", fix: "推荐字段非必填，可按富结果展示需要取舍" },
  "invalid-jsonld": { title: "JSON-LD 无法解析", fix: "修复 JSON-LD 语法" },
  "render-canonical-mismatch": { title: "canonical 被 JavaScript 改写", fix: "canonical 应在服务端 HTML 中输出且不被 JS 修改" },
  "render-canonical-js": { title: "canonical 只在渲染后 DOM 出现", fix: "canonical 改为服务端直出" },
  "render-h1-js": { title: "H1 只在渲染后 DOM 出现", fix: "H1 改为服务端直出" },
  "render-h1-modified": { title: "H1 被 JavaScript 修改", fix: "H1 保持服务端直出且不被 JS 改写" },
  "content-requires-js": { title: "页面内容依赖 JavaScript 渲染", fix: "关键正文改为服务端直出" },
  "duplicate-content": { title: "重复内容", fix: "确认 canonical 或内容差异" },
  "near-duplicate-content": { title: "近似重复内容", fix: "确认 canonical 或内容差异" },
  "soft-404": { title: "疑似软 404", fix: "无效页面应返回 404/410，而不是 200 空壳" },
  "blocked-by-robots": { title: "被 robots.txt 屏蔽", fix: "确认 robots.txt 是否误屏蔽" },
  "http-4xx": { title: "页面返回 4xx", fix: "确认链接或路由是否正确" },
  "http-5xx": { title: "页面返回 5xx", fix: "排查服务端错误" },
  "connection-error": { title: "请求失败", fix: "排查网络或服务" },
  "agent-ai-search-bot-blocked": { title: "AI 搜索爬虫被 robots.txt 屏蔽", fix: "确认是否希望被 AI 搜索收录" },
  "agent-ai-search-bot-partial": { title: "AI 搜索爬虫被部分屏蔽", fix: "确认是否希望被 AI 搜索收录" },
  "agent-bot-blocked-at-edge": { title: "AI 爬虫在边缘层被拦截", fix: "检查 WAF / CDN 拦截策略" },
};

// ---------------------------------------------------------------------------
// 外链复核：crawlie 会把连接失败（status 0）也报成 broken-link，这里只认 404/410/5xx
// ---------------------------------------------------------------------------

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function brokenTarget(detail) {
  if (!detail) return null;
  const idx = detail.lastIndexOf("→");
  if (idx === -1) return null;
  return detail.slice(idx + 1).trim();
}

async function verifyUrl(url) {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "user-agent": UA, accept: "text/html,*/*" },
      signal: AbortSignal.timeout(12_000),
    });
    return res.status;
  } catch {
    return 0;
  }
}

const brokenIssues = allIssues.filter((i) => i.rule === "broken-link");
const targetStatus = new Map();
await Promise.all(
  [...new Set(brokenIssues.map((i) => brokenTarget(i.detail)).filter(Boolean))].map(async (target) => {
    targetStatus.set(target, await verifyUrl(target));
  }),
);

function isConfirmedDead(status) {
  return status === 404 || status === 410 || (status >= 500 && status <= 599);
}

// ---------------------------------------------------------------------------
// 单页诊断
// ---------------------------------------------------------------------------

function textLen(s) {
  return [...(s ?? "")].length;
}

function selfCanonical(page) {
  if (!page.canonical || !page.url) return false;
  try {
    const c = new URL(page.canonical);
    const u = new URL(page.url);
    return c.origin === u.origin && c.pathname.replace(/\/$/, "") === u.pathname.replace(/\/$/, "");
  } catch {
    return false;
  }
}

function diagnosePage(page) {
  const issues = allIssues.filter((i) => i.url === page.url);
  const muted = issues.filter((i) => isMuted(i.rule));
  const active = issues.filter((i) => !isMuted(i.rule));

  const out = []; // { level: "error"|"warn"|"advice", title, evidence[], fix }
  const consumed = new Set();

  // 软 404：noindex + canonical 指向别处 + 无 H1 / Title 极短
  const noindex = /noindex/i.test(page.metaRobots ?? "");
  const soft404 =
    page.status === 200 &&
    noindex &&
    Boolean(page.canonicalized) &&
    ((page.h1?.length ?? 0) === 0 || textLen(page.title) <= 10);

  if (soft404) {
    for (const r of ["h1-missing", "noindex", "canonicalised", "noindex-canonical-conflict", "title-too-short"]) {
      consumed.add(r);
    }
    out.push({
      level: "error",
      title: "疑似软 404：无效页面返回 200 空壳",
      evidence: [
        `Title：${page.title ? `“${page.title}”（${textLen(page.title)} 字符）` : "空"}`,
        `H1：${page.h1?.length ?? 0} 个`,
        `meta robots：${page.metaRobots ?? "空"}`,
        `canonical：${page.canonical ?? "空"}`,
      ],
      fix: "无效商品/页面路径返回 404 或 410，不要返回 200 空壳；同时去掉 noindex+canonical 冲突",
    });
  }

  // 结构化数据推荐字段：按类型合并成一条
  const schemaRec = active.filter((i) => i.rule === "schema-missing-recommended");
  if (schemaRec.length > 0) {
    consumed.add("schema-missing-recommended");
    const grouped = new Map();
    for (const i of schemaRec) {
      const d = i.detail ?? "未知字段";
      grouped.set(d, (grouped.get(d) ?? 0) + 1);
    }
    const evidence = [...grouped.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([d, n]) => `${d} ×${n}`);
    if (grouped.size > 8) evidence.push(`另有 ${grouped.size - 8} 类`);
    out.push({
      level: "advice",
      title: `结构化数据缺少推荐字段（${schemaRec.length} 处）`,
      evidence,
      fix: "推荐字段非必填，按富结果展示需要取舍；优先补 Offer url、Organization logo 等有实际展示价值的字段",
    });
  }

  // 失效外链：只保留人工复核确认 404/410/5xx 的
  const broken = active.filter((i) => i.rule === "broken-link");
  if (broken.length > 0) {
    consumed.add("broken-link");
    const confirmed = new Map(); // target -> { status, count }
    const unconfirmed = [];
    for (const i of broken) {
      const target = brokenTarget(i.detail);
      if (!target) continue;
      const status = targetStatus.get(target) ?? 0;
      if (isConfirmedDead(status)) {
        const cur = confirmed.get(target) ?? { status, count: 0 };
        cur.count += 1;
        confirmed.set(target, cur);
      } else {
        unconfirmed.push(target);
      }
    }
    if (confirmed.size > 0) {
      out.push({
        level: "error",
        title: `失效外链（${confirmed.size} 个）`,
        evidence: [...confirmed.entries()].map(([u, v]) => `${u} → HTTP ${v.status}（页面上出现 ${v.count} 次）`),
        fix: "更新或移除这些失效链接",
      });
    }
    if (unconfirmed.length > 0) {
      muted.push({
        rule: "broken-link(unconfirmed)",
        severity: "notice",
        detail: `外链抓取失败但复核无法确认失效：${[...new Set(unconfirmed)].join(", ")}`,
      });
    }
  }

  // 其他规则：按规则合并成一条
  const rest = active.filter((i) => !consumed.has(i.rule));
  const byRule = new Map();
  for (const i of rest) {
    if (!byRule.has(i.rule)) byRule.set(i.rule, []);
    byRule.get(i.rule).push(i);
  }
  for (const [rule, items] of byRule) {
    const zh = RULE_ZH[rule] ?? { title: items[0].title ?? rule, fix: "参考 crawlie 规则说明" };
    const level = items.some((i) => i.severity === "error")
      ? "error"
      : items.some((i) => i.severity === "warning")
        ? "warn"
        : "advice";
    const evidence = [...new Set(items.map((i) => i.detail || i.title).filter(Boolean))].slice(0, 5);
    out.push({ level, title: zh.title, evidence, fix: zh.fix });
  }

  // 已通过项
  const passed = [];
  if (page.status === 200) {
    const hops = page.redirectChain?.length ?? 0;
    passed.push(`HTTP 200${hops ? `（${hops} 次跳转）` : "，无跳转"}`);
  }
  const titleLen = textLen(page.title);
  if (titleLen >= 30 && titleLen <= 60) passed.push(`Title 正常（${titleLen} 字符）`);
  const descLen = textLen(page.metaDescription);
  if (descLen > 0 && descLen <= 160) passed.push(`Meta Description 正常（${descLen} 字符）`);
  if ((page.h1?.length ?? 0) === 1) passed.push("唯一可见 H1");
  if (selfCanonical(page)) passed.push("canonical 自引用");
  if (!noindex) passed.push("meta robots 未设 noindex");
  if ((page.wordCount ?? 0) > 100) passed.push(`SSR 正文（${page.wordCount} 词）`);
  if ((page.invalidJsonld ?? 0) === 0) passed.push("JSON-LD 可解析");
  if (Array.isArray(page.schemaTypes) && page.schemaTypes.length > 0) {
    passed.push(`结构化数据（${page.schemaTypes.length} 种类型）`);
  }

  const errors = out.filter((i) => i.level === "error").length;
  const warns = out.filter((i) => i.level === "warn").length;
  const advices = out.filter((i) => i.level === "advice").length;
  const verdict =
    errors > 0 ? `需要修复（${errors} 个阻断问题${warns ? `，${warns} 个警告` : ""}${advices ? `，${advices} 个建议` : ""}）` : warns > 0 ? `有建议（${warns} 个警告${advices ? `，${advices} 个建议` : ""}）` : advices > 0 ? `有建议（${advices} 个提示）` : "通过";

  return { page, verdict, issues: out, passed, muted };
}

// ---------------------------------------------------------------------------
// 输出 Markdown
// ---------------------------------------------------------------------------

const LEVEL_LABEL = { error: "【需修复】", warn: "【警告】", advice: "【建议】" };

const results = pages.map(diagnosePage);
const lines = [];
lines.push("# SEO 诊断报告", "");
lines.push(`- 生成时间：${new Date().toLocaleString("zh-CN")}`);
lines.push(`- 页面数：${results.length}`);
lines.push("");

for (const r of results) {
  const p = r.page;
  lines.push("---", "");
  lines.push(`## ${p.url}`, "");
  lines.push(`**结论：${r.verdict}**`, "");
  if (r.issues.length > 0) {
    lines.push("### 需要关注", "");
    r.issues.forEach((it, idx) => {
      lines.push(`${idx + 1}. **${LEVEL_LABEL[it.level]}${it.title}**`);
      for (const ev of it.evidence) lines.push(`   - 证据：${ev}`);
      lines.push(`   - 怎么改：${it.fix}`);
    });
    lines.push("");
  }
  if (r.passed.length > 0) {
    lines.push("### 已通过", "");
    for (const c of r.passed) lines.push(`- ✓ ${c}`);
    lines.push("");
  }
  if (r.muted.length > 0) {
    lines.push(`### 已折叠的低优先提示（${r.muted.length} 条）`, "");
    const counts = new Map();
    for (const m of r.muted) counts.set(m.rule, (counts.get(m.rule) ?? 0) + 1);
    lines.push([...counts.entries()].map(([rule, n]) => `${rule}×${n}`).join("、"));
    lines.push("");
  }
}

const report = lines.join("\n");
if (outArg) {
  fs.writeFileSync(outArg, report);
  console.log(`已写入 ${outArg}`);
} else {
  console.log(report);
}
