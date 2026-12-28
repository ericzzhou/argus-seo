// 诊断层：读取 crawlie 的 JSON 输出，生成中文、结论先行的 SEO 诊断报告。
// crawlie 负责采集与通用规则；这里负责过滤噪音、翻译、按根因合并。

import { normalizeUserAgent, runCrawlie, runCrawlieCrawl } from "./crawlie.js";
import { checkPageJsonLd, type JsonLdCheckResult } from "./jsonld.js";
import { checkPageSsr, type SsrCheckResult } from "./ssr.js";
import type {
  CrawlieIssue,
  CrawliePage,
  CrawlieRaw,
  CrawlieRedirectHop,
  CrawlOptions,
  DiagnoseOptions,
  DiagnosisIssue,
  DiagnosisPage,
  DiagnosisReport,
  IssueLevel,
  MutedRuleCount,
} from "./types.js";

// 默认不进入主报告的规则：安全响应头、图片细节、通用 GEO/Agent 建议、可读性、URL 细节等
export const MUTED_RULES = new Set<string>([
  "no-hsts",
  "no-csp",
  "no-content-type-options",
  "no-frame-options",
  "no-referrer-policy",
  "no-compression",
  "image-no-dimensions",
  "image-missing-alt",
  "image-too-heavy",
  "slow-response",
  "large-page",
  "lcp-poor",
  "lcp-needs-improvement",
  "cls-poor",
  "cls-needs-improvement",
  "fcp-slow",
  "geo-no-llms-txt",
  "geo-no-author",
  "geo-not-answerable",
  "geo-no-semantic-html",
  "geo-thin-for-ai",
  "geo-no-structured-data",
  "geo-ready",
  "agent-no-markdown",
  "agent-no-content-signals",
  "agent-no-discovery",
  "agent-no-link-header",
  "readability-difficult",
  "readability-very-difficult",
  "spelling-errors",
  "thin-content",
  "low-text-ratio",
  "protocol-relative-links",
  "favicon-missing",
  "deprecated-html",
  "url-uppercase",
  "url-underscores",
  "url-non-ascii",
  "url-too-long",
  "url-parameters",
  "url-tracking-params",
  "url-internal-search",
  "amp-broken",
  "amp-redirect",
]);

export function isMutedRule(rule: string): boolean {
  return MUTED_RULES.has(rule) || rule.startsWith("a11y-");
}

// crawlie 规则 ID → 中文问题 + 修法；未收录的规则回退到 crawlie 英文标题
export const RULE_ZH: Record<string, { title: string; fix: string }> = {
  "broken-link": { title: "失效外链", fix: "更新或移除返回 404/410 的链接" },
  "connection-error": { title: "请求失败", fix: "排查网络或服务端是否可访问" },
  "server-error": { title: "页面返回 5xx", fix: "排查服务端错误" },
  "client-error": { title: "页面返回 4xx", fix: "确认链接或路由是否正确" },
  redirect: { title: "页面发生重定向", fix: "确认重定向目标是否为最终可索引的 200 页面" },
  "redirect-chain": { title: "重定向链", fix: "合并重定向，保证入口 URL 最多 1 跳到达最终页" },
  "redirect-loop": { title: "重定向循环", fix: "检查 301/302 映射是否存在循环" },
  "redirect-temporary": { title: "临时重定向", fix: "长期目标页使用 301 而不是 302" },
  "redirect-out-of-scope": { title: "跳转到站外", fix: "确认跨域跳转是否预期" },
  "meta-refresh": { title: "Meta Refresh 跳转", fix: "改用 HTTP 301/302" },
  "canonical-missing": { title: "缺少 canonical", fix: "为可索引页面输出唯一 canonical" },
  canonicalised: { title: "canonical 指向其他页面", fix: "确认规范页是否正确；可索引页应自引用" },
  "canonical-to-broken": { title: "canonical 指向失效 URL", fix: "修正 canonical 目标" },
  "canonical-to-redirect": { title: "canonical 指向重定向 URL", fix: "canonical 直接指向最终 200 地址" },
  "canonical-cross-host": { title: "canonical 指向其他域名", fix: "跨域名 canonical 会把权重转移出去，确认是否预期" },
  "canonical-conflict": { title: "多个互相冲突的 canonical", fix: "只输出一个 canonical" },
  "canonical-multiple": { title: "多个 canonical", fix: "只输出一个 canonical" },
  "render-canonical-mismatch": { title: "canonical 被 JavaScript 改写", fix: "canonical 应在服务端 HTML 中输出且不被 JS 修改" },
  "render-canonical-js": { title: "canonical 只在渲染后 DOM 出现", fix: "canonical 改为服务端直出" },
  "h1-missing": { title: "缺少 H1", fix: "页面应有且仅有 1 个可见 H1" },
  "h1-multiple": { title: "多个 H1", fix: "保留 1 个主 H1，其余降为 H2" },
  "h1-too-long": { title: "H1 过长", fix: "H1 保持简洁，能说清页面主题" },
  "h1-duplicate": { title: "H1 重复", fix: "每个页面 H1 保持唯一" },
  "h2-missing": { title: "缺少 H2", fix: "长页面补 H2 小标题" },
  "render-h1-js": { title: "H1 只在渲染后 DOM 出现", fix: "H1 改为服务端直出" },
  "render-h1-modified": { title: "H1 被 JavaScript 修改", fix: "H1 保持服务端直出且不被 JS 改写" },
  noindex: { title: "页面标记了 noindex", fix: "全站统一不设 noindex；参数变种页由 canonical 收拢权重" },
  nofollow: { title: "页面标记了 nofollow", fix: "确认是否预期" },
  "noindex-canonical-conflict": {
    title: "noindex 与 canonical 同时存在",
    fix: "全站统一不设 noindex，移除即可避免与 canonical 冲突；参数变种页靠 canonical 收拢权重",
  },
  "x-robots-noindex": { title: "响应头 X-Robots-Tag 含 noindex", fix: "确认是否预期" },
  "robots-none": { title: "meta robots=none", fix: "确认是否预期" },
  "blocked-by-robots": { title: "被 robots.txt 屏蔽", fix: "确认 robots.txt 是否误屏蔽" },
  "no-robots-txt": { title: "缺少 robots.txt", fix: "补 robots.txt" },
  "sitemap-broken": { title: "sitemap 中含失效 URL", fix: "清理 sitemap" },
  "sitemap-redirect": { title: "sitemap 中含重定向 URL", fix: "sitemap 只放最终 200 地址" },
  "sitemap-noindex": { title: "sitemap 中含 noindex URL", fix: "noindex 页面不要放进 sitemap" },
  "sitemap-canonicalized": { title: "sitemap 中含非规范页", fix: "sitemap 只放 canonical 页" },
  "not-in-sitemap": { title: "可索引页面未出现在 sitemap", fix: "确认是否应加入 sitemap" },
  "render-noindex-raw-only": { title: "noindex 只存在于原始 HTML", fix: "确认源站是否应输出 noindex" },
  "render-noindex-js": { title: "noindex 由 JavaScript 注入", fix: "noindex 改为服务端直出" },
  "content-requires-js": { title: "页面内容依赖 JavaScript 渲染", fix: "关键正文改为服务端直出" },
  "structured-data-invalid": { title: "JSON-LD 无法解析", fix: "修复 JSON-LD 语法" },
  "structured-data-missing": { title: "页面没有结构化数据", fix: "按页面类型补 JSON-LD" },
  "schema-missing-required": { title: "结构化数据缺少必填字段", fix: "补齐必填字段，否则富结果可能不通过校验" },
  "schema-missing-recommended": { title: "结构化数据缺少推荐字段", fix: "推荐字段非必填，按富结果展示需要取舍" },
  "title-missing": { title: "缺少 Title", fix: "在页面 metadata 中补 Title" },
  "title-too-short": { title: "Title 过短", fix: "Title 建议 30–60 字符，能说清页面主题" },
  "title-too-long": { title: "Title 过长", fix: "Title 建议不超过 60 字符，避免在搜索结果中被截断" },
  "title-multiple": { title: "多个 Title", fix: "只输出 1 个 Title" },
  "title-duplicate": { title: "Title 重复", fix: "不同页面应有不同的 Title" },
  "description-missing": { title: "缺少 Meta Description", fix: "补 meta description" },
  "description-too-long": { title: "Meta Description 过长", fix: "Meta Description 建议 ≤160 字符" },
  "description-too-short": { title: "Meta Description 过短", fix: "Meta Description 建议 70–160 字符" },
  "description-multiple": { title: "多个 Meta Description", fix: "只输出 1 个 Meta Description" },
  "description-duplicate": { title: "Meta Description 重复", fix: "不同页面应有不同的描述" },
  "render-title-js": { title: "Title 只在渲染后 DOM 出现", fix: "Title 改为服务端直出" },
  "render-title-modified": { title: "Title 被 JavaScript 修改", fix: "Title 保持服务端直出且不被 JS 改写" },
  "render-description-js": { title: "Meta Description 只在渲染后 DOM 出现", fix: "Meta Description 改为服务端直出" },
  "render-description-modified": { title: "Meta Description 被 JavaScript 修改", fix: "保持服务端直出且不被 JS 改写" },
  "og-missing": { title: "缺少 Open Graph 标签", fix: "补 og:title、og:description、og:image、og:url" },
  "og-incomplete": { title: "Open Graph 缺少图片", fix: "补 og:image" },
  "twitter-missing": { title: "缺少 Twitter Card", fix: "补 twitter:card、标题、描述和图片" },
  "pagination-broken": { title: "分页链接失效", fix: "修复分页链接" },
  orphan: { title: "孤立页面", fix: "从站内入口添加链接" },
  "dead-end": { title: "死胡同页面", fix: "页面内补站内链接" },
  "deep-page": { title: "点击深度过深", fix: "缩短入口路径" },
  "too-many-links": { title: "页面外链过多", fix: "精简页面链接" },
  "nofollow-internal-links": { title: "站内链接带 nofollow", fix: "去掉站内链接的 nofollow" },
  "generic-anchor-text": { title: "锚文本过于笼统", fix: "使用描述性锚文本" },
  "render-js-only-links": { title: "站内链接只在渲染后出现", fix: "站内链接改为服务端输出" },
  "lang-missing": { title: "html 缺少 lang", fix: "输出正确的 html lang 属性" },
  "hreflang-incomplete": { title: "hreflang 不完整", fix: "补全 hreflang" },
  "hreflang-invalid-code": { title: "hreflang 语言码非法", fix: "使用合法的 ISO 语言码" },
  "hreflang-broken": { title: "hreflang 指向失效 URL", fix: "修正 hreflang 目标" },
  "hreflang-no-return": { title: "hreflang 缺少回指", fix: "补齐双向 hreflang" },
  "hreflang-no-x-default": { title: "hreflang 缺少 x-default", fix: "补 x-default" },
  "viewport-missing": { title: "缺少 viewport", fix: "补 viewport meta" },
  "viewport-multiple": { title: "多个 viewport", fix: "只保留一个 viewport" },
  "soft-404": { title: "疑似软 404", fix: "无效页面应返回 404/410，而不是 200 空壳" },
  "lorem-ipsum": { title: "页面含占位文案", fix: "替换 Lorem Ipsum" },
  "duplicate-content": { title: "重复内容", fix: "确认 canonical 或内容差异" },
  "near-duplicate-content": { title: "近似重复内容", fix: "确认 canonical 或内容差异" },
  "not-secure": { title: "页面未使用 HTTPS", fix: "改为 HTTPS" },
  "mixed-content": { title: "Mixed Content", fix: "把 http:// 资源改为 https://" },
  "url-space": { title: "URL 含空格", fix: "URL 不应包含空格" },
  "url-double-slash": { title: "URL 含多余斜杠", fix: "规范 URL 路径" },
  "url-repetitive-path": { title: "URL 路径重复", fix: "检查路径拼接是否重复" },
  "url-case-duplicate": { title: "URL 大小写重复页", fix: "统一大小写并 301" },
  "url-slash-duplicate": { title: "URL 尾斜杠重复页", fix: "统一尾斜杠策略并 301" },
  "agent-ai-search-bot-blocked": { title: "AI 搜索爬虫被 robots.txt 屏蔽", fix: "确认是否希望被 AI 搜索收录" },
  "agent-ai-search-bot-partial": { title: "AI 搜索爬虫被部分屏蔽", fix: "确认是否希望被 AI 搜索收录" },
  "agent-bot-blocked-at-edge": { title: "AI 爬虫在边缘层被拦截", fix: "检查 WAF / CDN 拦截策略" },
};

export const RULE_POLICY = {
  mutedRules: [...MUTED_RULES].sort(),
  mutedPrefixes: ["a11y-"],
  ruleZh: RULE_ZH,
};

// ---------------------------------------------------------------------------
// 外链复核：crawlie 会把连接失败（status 0）也报成 broken-link，只认 404/410/5xx
// ---------------------------------------------------------------------------

const BROKEN_UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36";

function brokenTarget(detail: string): string | null {
  const idx = detail.lastIndexOf("→");
  if (idx === -1) return null;
  const target = detail.slice(idx + 1).trim();
  return target || null;
}

async function verifyUrl(url: string, userAgent?: string): Promise<number> {
  try {
    const res = await fetch(url, {
      method: "GET",
      redirect: "follow",
      headers: { "user-agent": userAgent || BROKEN_UA, accept: "text/html,*/*" },
      signal: AbortSignal.timeout(12_000),
    });
    return res.status;
  } catch {
    return 0;
  }
}

function isConfirmedDead(status: number): boolean {
  return status === 404 || status === 410 || (status >= 500 && status <= 599);
}

function textLen(s: string | undefined | null): number {
  return [...(s ?? "")].length;
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

const LEVEL_ORDER: Record<IssueLevel, number> = { error: 0, warn: 1, advice: 2 };

function normalizeUrlForCompare(u: URL): string {
  const copy = new URL(u.toString());
  copy.hash = "";
  return copy.origin + copy.pathname.replace(/\/$/, "") + copy.search;
}

function sameUrl(a: string, b: string): boolean {
  try {
    return normalizeUrlForCompare(new URL(a)) === normalizeUrlForCompare(new URL(b));
  } catch {
    return false;
  }
}

function selfCanonical(page: CrawliePage): boolean {
  if (!page.canonical || !page.url) return false;
  return sameUrl(page.canonical, page.url);
}

function urlBase(u: URL): string {
  return u.origin + u.pathname.replace(/\/$/, "");
}

/** 按参数白名单计算期望的 canonical：只保留 page（且 page>=2），其余参数全部剥离；page=1 指回无参主页面。 */
function expectedWhitelistedCanonical(url: string): string | null {
  try {
    const u = new URL(url);
    const rawPage = u.searchParams.get("page");
    const keepPage = rawPage !== null && /^\d+$/.test(rawPage) && Number(rawPage) >= 2;
    return u.origin + u.pathname + (keepPage ? `?page=${rawPage}` : "");
  } catch {
    return null;
  }
}

/** 当前 URL 按白名单应去掉的参数名列表。 */
function whitelistedRemovedParams(url: string): string[] {
  try {
    const u = new URL(url);
    const rawPage = u.searchParams.get("page");
    const keepPage = rawPage !== null && /^\d+$/.test(rawPage) && Number(rawPage) >= 2;
    return [...new Set([...u.searchParams.keys()].filter((k) => !(keepPage && k === "page")))];
  } catch {
    return [];
  }
}

function diagnosePage(
  page: CrawliePage,
  allIssues: CrawlieIssue[],
  targetStatus: Map<string, number>,
  jsonLd?: JsonLdCheckResult,
  ssr?: SsrCheckResult,
): DiagnosisPage {
  const url = page.url ?? "";
  const pageUrls = new Set([page.url, page.finalUrl].filter((v): v is string => Boolean(v)));
  const issues = allIssues.filter((i) => Boolean(i.url) && pageUrls.has(i.url as string));
  const muted: Array<{ rule: string; count: number }> = [];
  const addMuted = (rule: string) => {
    const cur = muted.find((m) => m.rule === rule);
    if (cur) cur.count += 1;
    else muted.push({ rule, count: 1 });
  };

  const active: CrawlieIssue[] = [];
  for (const i of issues) {
    const rule = i.rule ?? "";
    if (isMutedRule(rule)) addMuted(rule);
    else active.push(i);
  }

  const out: DiagnosisIssue[] = [];
  const consumed = new Set<string>();

  // 重定向链：把每一跳（来源 → 目标 + 状态码）列出来，并给出可直接落地的合并方式
  const redirectChainIssue = active.find((i) => i.rule === "redirect-chain");
  if (redirectChainIssue) {
    consumed.add("redirect-chain");
    const chain = (page.redirectChain ?? []) as CrawlieRedirectHop[];
    const finalUrl = page.finalUrl || chain[chain.length - 1]?.to || "";
    const evidence: string[] = [];
    for (const hop of chain) {
      if (!hop?.from && !hop?.to) continue;
      evidence.push(`${hop.from ?? "?"} → ${hop.to ?? "?"}（HTTP ${hop.status ?? "?"}）`);
    }
    if (chain.length > 0) {
      evidence.push(`共 ${chain.length} 跳，最终页：${finalUrl || url}`);
    } else {
      evidence.push(redirectChainIssue.detail || "存在多次跳转");
    }
    const firstFrom = chain[0]?.from || url;
    let fix = "合并重定向，保证入口 URL 最多 1 跳到达最终页";
    if (firstFrom && finalUrl) {
      const skipped = chain.slice(0, -1).map((h) => h?.to).filter(Boolean);
      fix =
        skipped.length > 0
          ? `让入口 ${firstFrom} 直接 301 到最终页 ${finalUrl}，跳过中间地址 ${skipped.join("、")}；同时把站内链接、导航、sitemap 等改为直接指向最终页`
          : `让入口 ${firstFrom} 直接 301 到最终页 ${finalUrl}，并把站内链接改为直接指向最终页`;
    }
    out.push({ level: "warn", title: "重定向链", evidence, fix });
  }

  // canonical 参数白名单：只保留 page（且 page>=2），其余跟踪/筛选/排序参数全部剥离；page=1 指回无参主页面
  const parsedUrl = (() => {
    try {
      return new URL(url);
    } catch {
      return null;
    }
  })();
  const hasQuery = Boolean(parsedUrl && [...parsedUrl.searchParams.keys()].length > 0);
  const expectedCanonical = expectedWhitelistedCanonical(url);
  const canonicalMatchesWhitelist =
    Boolean(page.canonical && expectedCanonical && sameUrl(page.canonical as string, expectedCanonical));
  const canonicalIsCleanVariant =
    canonicalMatchesWhitelist && Boolean(expectedCanonical) && !sameUrl(url, expectedCanonical as string);
  const removedParams = canonicalIsCleanVariant ? whitelistedRemovedParams(url) : [];
  if (canonicalIsCleanVariant) {
    consumed.add("canonicalised");
    consumed.add("canonical-cross-host");
  }

  // 带查询参数但 canonical 与白名单期望不一致（同 origin/path）→ 违反白名单；跨路径 canonical 仍走通用规则
  if (hasQuery && page.canonical && expectedCanonical && !canonicalMatchesWhitelist) {
    try {
      const curUrl = new URL(url);
      const canUrl = new URL(page.canonical);
      if (urlBase(curUrl) === urlBase(canUrl)) {
        consumed.add("canonicalised");
        consumed.add("canonical-cross-host");
        out.push({
          level: "warn",
          title: "canonical 不符合参数白名单",
          evidence: [
            `当前：${url}`,
            `canonical：${page.canonical}`,
            `按白名单应为：${expectedCanonical}`,
          ],
          fix: "canonical 只保留 page（且 page>=2），其余跟踪/筛选/排序参数全部剥离；page=1 及无 page 的页面指向无参主页面",
        });
      }
    } catch {
      /* canonical 非法 URL，交给 crawlie 报告 */
    }
  }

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
  } else if (noindex) {
    // 全站统一不设 noindex：任何 noindex 都违反规则，且与 canonical 收拢权重的策略冲突
    consumed.add("noindex");
    consumed.add("noindex-canonical-conflict");
    out.push({
      level: "warn",
      title: "页面设置了 noindex",
      evidence: [`meta robots：${page.metaRobots ?? ""}`, `canonical：${page.canonical ?? "空"}`],
      fix: "全站统一不设 noindex：移除 meta robots 中的 noindex；参数变种页由 canonical 收拢权重，canonical 与 noindex 无需并存",
    });
  }

  const schemaRec = active.filter((i) => i.rule === "schema-missing-recommended");
  if (schemaRec.length > 0) {
    consumed.add("schema-missing-recommended");
    const groups = new Map<string, { type: string; fields: string[]; count: number }>();
    for (const i of schemaRec) {
      const d = (i.detail ?? "未知字段").trim();
      const m = d.match(/^(.+?):\s*missing\s+(.+)$/i);
      const type = m ? m[1].trim() : "未知类型";
      const fields = m
        ? m[2]
            .split(/,\s*/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [d];
      const key = `${type}|${[...fields].sort().join(",")}`;
      const cur = groups.get(key) ?? { type, fields, count: 0 };
      cur.count += 1;
      groups.set(key, cur);
    }
    const entries = [...groups.values()].sort((a, b) => b.count - a.count);
    const typeCount = new Set(entries.map((e) => e.type)).size;
    const evidence = entries.slice(0, 8).map((g) => `${g.type} ×${g.count}：缺少 ${g.fields.join("、")}`);
    if (entries.length > 8) evidence.push(`另有 ${entries.length - 8} 类`);

    const fieldHints: Record<string, string> = {
      review: "review 仅在页面有真实用户评价时补，不要编造",
      worstRating: "worstRating 补最低分（通常为 1）",
      bestRating: "bestRating 补最高分（通常为 5）",
      logo: "logo 补绝对 https 图片地址",
      sameAs: "sameAs 补官网、社媒等权威主页链接",
      contactPoint: "contactPoint 补客服联系方式",
      url: "Offer 的 url 补商品干净 URL",
      priceValidUntil: "priceValidUntil 补价格有效期",
    };
    const allFields = [...new Set(entries.flatMap((e) => e.fields))];
    const hints = allFields.map((f) => fieldHints[f] ?? `${f} 参考 Google 结构化数据推荐字段说明补齐`);
    const repeated = entries.filter((e) => e.count > 1);
    let fix = `推荐字段非必填、不影响收录，按需补齐可提升富结果展示完整度：${hints.join("；")}`;
    if (repeated.length > 0) {
      fix += `。同类节点重复出现（如列表页多个商品），建议改一处模板或集中定义一个主节点后用 @id 引用，一次修复多处`;
    }
    out.push({
      level: "advice",
      title: `结构化数据缺少推荐字段（${typeCount} 类节点，共 ${schemaRec.length} 处）`,
      evidence,
      fix,
    });
  }

  const broken = active.filter((i) => i.rule === "broken-link");
  if (broken.length > 0) {
    consumed.add("broken-link");
    const confirmed = new Map<string, { status: number; count: number }>();
    const unconfirmed: string[] = [];
    for (const i of broken) {
      const target = brokenTarget(i.detail ?? "");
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
    for (const _ of new Set(unconfirmed)) addMuted("broken-link(unconfirmed)");
  }

  const rest = active.filter((i) => !consumed.has(i.rule ?? ""));
  const byRule = new Map<string, CrawlieIssue[]>();
  for (const i of rest) {
    const rule = i.rule ?? "";
    if (!byRule.has(rule)) byRule.set(rule, []);
    byRule.get(rule)!.push(i);
  }
  for (const [rule, items] of byRule) {
    const zh = RULE_ZH[rule] ?? { title: items[0].title ?? rule, fix: "参考 crawlie 规则说明" };
    const level: IssueLevel = items.some((i) => i.severity === "error")
      ? "error"
      : items.some((i) => i.severity === "warning")
        ? "warn"
        : "advice";
    const evidence = [...new Set(items.map((i) => i.detail || i.title).filter((v): v is string => Boolean(v)))].slice(0, 5);
    out.push({ level, title: zh.title, evidence, fix: zh.fix });
  }

  // JSON-LD 字段级检查（诊断层自己抓原始 HTML 补充）
  if (jsonLd && jsonLd.issues.length > 0) out.push(...jsonLd.issues);
  if (ssr?.issue) out.push(ssr.issue);
  out.sort((a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level]);

  const passed: string[] = [];
  if (page.status === 200) {
    const hops = page.redirectChain?.length ?? 0;
    passed.push(`HTTP 200${hops ? `（${hops} 次跳转）` : "，无跳转"}`);
  }
  const titleLen = textLen(page.title);
  if (titleLen >= 30 && titleLen <= 60) passed.push(`Title 正常（${titleLen} 字符）`);
  const descLen = textLen(page.metaDescription);
  if (descLen > 0 && descLen <= 160) passed.push(`Meta Description 正常（${descLen} 字符）`);
  if ((page.h1?.length ?? 0) === 1) passed.push("唯一可见 H1");
  if (canonicalIsCleanVariant) {
    const removedText = [...new Set(removedParams)].join("、");
    passed.push(`canonical 符合参数白名单（已去掉参数 ${removedText}）`);
  } else if (canonicalMatchesWhitelist && selfCanonical(page)) {
    passed.push("canonical 自引用");
  }
  if (!noindex) passed.push("meta robots 未设 noindex");
  if (ssr?.checked) {
    if (!ssr.issue) {
      passed.push(`正文已 SSR（原始 HTML ${ssr.rawWords} 词 / 渲染后 ${ssr.renderedWords} 词）`);
    }
  } else if ((page.wordCount ?? 0) > 100) {
    passed.push(`SSR 正文（${page.wordCount} 词）`);
  }
  if ((page.invalidJsonld ?? 0) === 0) passed.push("JSON-LD 可解析");
  if (Array.isArray(page.schemaTypes) && page.schemaTypes.length > 0) {
    passed.push(`结构化数据（${page.schemaTypes.length} 种类型）`);
  }
  if (jsonLd?.checked && jsonLd.issues.length === 0) {
    passed.push("JSON-LD 字段规范（绝对 https 图片、干净 URL、含 @context）");
  }

  const errors = out.filter((i) => i.level === "error").length;
  const warns = out.filter((i) => i.level === "warn").length;
  const advices = out.filter((i) => i.level === "advice").length;
  let verdict: string;
  let verdictLevel: IssueLevel | "pass";
  if (errors > 0) {
    verdict = `需要修复（${errors} 个阻断问题${warns ? `，${warns} 个警告` : ""}${advices ? `，${advices} 个建议` : ""}）`;
    verdictLevel = "error";
  } else if (warns > 0) {
    verdict = `有建议（${warns} 个警告${advices ? `，${advices} 个建议` : ""}）`;
    verdictLevel = "warn";
  } else if (advices > 0) {
    verdict = `通过（另有 ${advices} 个可选提示）`;
    verdictLevel = "pass";
  } else {
    verdict = "通过";
    verdictLevel = "pass";
  }

  const mutedCount = muted.reduce((n, m) => n + m.count, 0);
  return {
    url,
    finalUrl: page.finalUrl ?? url,
    status: page.status ?? 0,
    title: page.title ?? "",
    metaDescription: page.metaDescription ?? "",
    h1: Array.isArray(page.h1) ? page.h1 : [],
    wordCount: num(page.wordCount),
    schemaTypes: Array.isArray(page.schemaTypes) ? page.schemaTypes : [],
    canonical: page.canonical ?? "",
    metaRobots: page.metaRobots ?? "",
    hops: Array.isArray(page.redirectChain) ? page.redirectChain.length : 0,
    responseTimeMs: num(page.responseTimeMs),
    sizeBytes: num(page.sizeBytes),
    indexable: Boolean(page.indexable),
    verdict,
    verdictLevel,
    issues: out,
    passed,
    muted,
    mutedCount,
    rawIssueCount: issues.length,
  };
}

export async function buildDiagnosis(
  raw: CrawlieRaw,
  options: {
    crawlieRawPath?: string;
    userAgent?: string;
    ssrRenderer?: (url: string) => Promise<number | null>;
  } = {},
): Promise<DiagnosisReport> {
  const ua = normalizeUserAgent(options.userAgent);
  const pages = raw.pages ?? [];
  const allIssues = raw.issues ?? [];

  const brokenTargets = [
    ...new Set(
      allIssues
        .filter((i) => i.rule === "broken-link")
        .map((i) => brokenTarget(i.detail ?? ""))
        .filter((v): v is string => Boolean(v)),
    ),
  ];
  const targetStatus = new Map<string, number>();
  const jsonLdResults = new Map<string, JsonLdCheckResult>();
  const ssrResults = new Map<string, SsrCheckResult>();
  const ssrPages = pages.filter((p) => p.status === 200 && Boolean(p.url));
  await Promise.all([
    ...brokenTargets.map(async (target) => {
      targetStatus.set(target, await verifyUrl(target, ua));
    }),
    ...pages.map(async (p) => {
      const url = p.url ?? "";
      if (!url || p.status !== 200) return;
      const hasSchema =
        (Array.isArray(p.schemaTypes) && p.schemaTypes.length > 0) || num(p.invalidJsonld) > 0;
      if (!hasSchema) return;
      jsonLdResults.set(url, await checkPageJsonLd(url, ua));
    }),
    runWithConcurrency(ssrPages, 2, async (p) => {
      const url = p.url ?? "";
      ssrResults.set(url, await checkPageSsr(url, p.wordCount, { renderer: options.ssrRenderer }));
    }),
  ]);

  return {
    generatedAt: new Date().toISOString(),
    pages: pages.map((p) => {
      const url = p.url ?? "";
      return diagnosePage(p, allIssues, targetStatus, jsonLdResults.get(url), ssrResults.get(url));
    }),
    crawlieRawPath: options.crawlieRawPath,
    crawlieSummary: raw.summary,
    // crawlie 始终会输出基于 robots.txt 的 agent 概况；只有开启 --probe-bots 做了边缘探测才写入报告
    crawlieAgent: (raw.agent as { probed?: boolean } | undefined)?.probed ? raw.agent : undefined,
  };
}

async function runWithConcurrency<T>(items: T[], limit: number, fn: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const workers = Array.from({ length: Math.min(Math.max(limit, 1), items.length) }, async () => {
    while (next < items.length) {
      const item = items[next++];
      await fn(item);
    }
  });
  await Promise.all(workers);
}

export async function diagnoseUrls(urls: string[], options: DiagnoseOptions = {}): Promise<DiagnosisReport> {
  if (urls.length === 0) throw new Error("至少需要一个 URL");
  const crawlie = await runCrawlie(urls, {
    bin: options.crawlieBin,
    probeBots: options.probeBots,
    userAgent: options.userAgent,
    savePath: options.crawlieRawPath,
  });
  if (!crawlie) {
    throw new Error("crawlie 执行失败，请确认已安装 crawlie，或使用 --crawlie-bin 指定路径");
  }
  return buildDiagnosis((crawlie.raw ?? {}) as CrawlieRaw, {
    crawlieRawPath: crawlie.rawPath,
    userAgent: options.userAgent,
    ssrRenderer: options.ssrRenderer,
  });
}

/** 整站爬取（`crawlie crawl`）后生成同一套诊断报告。 */
export async function diagnoseCrawl(url: string, options: CrawlOptions = {}): Promise<DiagnosisReport> {
  if (!url) throw new Error("需要一个 URL");
  const crawlie = await runCrawlieCrawl(url, {
    bin: options.crawlieBin,
    probeBots: options.probeBots,
    userAgent: options.userAgent,
    savePath: options.crawlieRawPath,
    maxPages: options.maxPages,
    maxDepth: options.maxDepth,
    render: options.render,
    checkExternal: options.checkExternal,
    respectRobots: options.respectRobots,
    useSitemap: options.useSitemap,
  });
  if (!crawlie) {
    throw new Error("crawlie 执行失败，请确认已安装 crawlie，或使用 --crawlie-bin 指定路径");
  }
  return buildDiagnosis((crawlie.raw ?? {}) as CrawlieRaw, {
    crawlieRawPath: crawlie.rawPath,
    userAgent: options.userAgent,
    ssrRenderer: options.ssrRenderer,
  });
}

// ---------------------------------------------------------------------------
// 输出格式
// ---------------------------------------------------------------------------

const LEVEL_LABEL: Record<IssueLevel, string> = { error: "【需修复】", warn: "【警告】", advice: "【建议】" };

export function diagnosisToMarkdown(report: DiagnosisReport): string {
  const lines: string[] = [];
  lines.push("# SEO 诊断报告", "");
  lines.push(`- 生成时间：${new Date(report.generatedAt).toLocaleString("zh-CN")}`);
  lines.push(`- 页面数：${report.pages.length}`);
  if (report.crawlieRawPath) lines.push(`- crawlie 原始 JSON：${report.crawlieRawPath}`);
  lines.push("");

  for (const p of report.pages) {
    lines.push("---", "");
    lines.push(`## ${p.url}`, "");
    lines.push(`**结论：${p.verdict}**`, "");
    if (p.issues.length > 0) {
      lines.push("### 需要关注", "");
      p.issues.forEach((it, idx) => {
        lines.push(`${idx + 1}. **${LEVEL_LABEL[it.level]}${it.title}**`);
        for (const ev of it.evidence) lines.push(`   - 证据：${ev}`);
        lines.push(`   - 怎么改：${it.fix}`);
      });
      lines.push("");
    }
    if (p.passed.length > 0) {
      lines.push("### 已通过", "");
      for (const c of p.passed) lines.push(`- ✓ ${c}`);
      lines.push("");
    }
    if (p.mutedCount > 0) {
      lines.push(`### 已折叠的低优先提示（${p.mutedCount} 条）`, "");
      lines.push(p.muted.map((m) => `${m.rule}×${m.count}`).join("、"));
      lines.push("");
    }
  }
  return lines.join("\n");
}

export function diagnosisToJson(report: DiagnosisReport): string {
  return JSON.stringify(report, null, 2);
}

function csvCell(v: unknown): string {
  return `"${String(v ?? "").replace(/"/g, '""')}"`;
}

export function diagnosisToCsv(report: DiagnosisReport): string {
  const header = ["url", "verdict_level", "verdict", "level", "title", "evidence", "fix"];
  const rows: string[] = [];
  for (const p of report.pages) {
    if (p.issues.length === 0) {
      rows.push([csvCell(p.url), csvCell(p.verdictLevel), csvCell(p.verdict), "", "", "", ""].join(","));
    }
    for (const it of p.issues) {
      rows.push(
        [csvCell(p.url), csvCell(p.verdictLevel), csvCell(p.verdict), csvCell(it.level), csvCell(it.title), csvCell(it.evidence.join("; ")), csvCell(it.fix)].join(","),
      );
    }
  }
  return [header.join(","), ...rows].join("\n");
}

export function diagnosisToPretty(report: DiagnosisReport): string {
  return report.pages
    .map((p) => {
      const lines = [`${p.url} | ${p.verdict}`];
      for (const it of p.issues) lines.push(`  ${it.level.toUpperCase()} ${it.title}`);
      return lines.join("\n");
    })
    .join("\n");
}
