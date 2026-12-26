import { fetchRaw, fetchRobots, robotsBlocks, DEFAULT_UA } from "./fetch.js";
import { parseLivePage, jsonLdTypesAndErrors } from "./parse.js";
import { RULE_META, CRAWLIE_KEEP_RULES } from "./rules.js";
import { runCrawlie } from "./crawlie.js";
import { collectRendered } from "./browser.js";
import type {
  AuditOptions, AuditPlugin, AuditResult, AuditSummary, BrowserRendered, CrawlieIssue, CrawliePage,
  Finding, PaginationInfo, ParsedPage, RawFetchResult, RuleMeta, Severity,
} from "./types.js";

export function pageTypeOf(inputUrl: string): string {
  let pathname: string;
  try {
    pathname = new URL(inputUrl).pathname;
  } catch {
    return "other";
  }
  if (/^\/[a-z]{2}\/[a-z]{2}\/c\//.test(pathname)) return "category";
  if (/^\/[a-z]{2}\/[a-z]{2}\/p\//.test(pathname)) return "pdp";
  if (/^\/[a-z]{2}\/[a-z]{2}\/b\//.test(pathname)) return "brand";
  if (/^\/[a-z]{2}\/[a-z]{2}\/collections\//.test(pathname)) return "collection";
  if (/^\/[a-z]{2}\/[a-z]{2}\/story\//.test(pathname)) return "story";
  if (/^\/[a-z]{2}\/[a-z]{2}\/article\//.test(pathname)) return "article";
  if (/^\/[a-z]{2}\/[a-z]{2}\/?$/.test(pathname)) return "home";
  return "other";
}

function normText(v: unknown): string {
  return String(v ?? "").replace(/\s+/g, " ").trim();
}

function canonicalEqualsUrl(canonical: string, url: string): boolean {
  if (!canonical) return false;
  try {
    const c = new URL(canonical);
    const u = new URL(url);
    const normPath = (p: string) => p.replace(/\/+$/, "") || "/";
    return c.host.toLowerCase() === u.host.toLowerCase() && normPath(c.pathname) === normPath(u.pathname) && c.search === u.search;
  } catch {
    return false;
  }
}

function walkJsonLd(value: unknown, out: any[]): void {
  if (Array.isArray(value)) {
    value.forEach((v) => walkJsonLd(v, out));
    return;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, any>;
    out.push(obj);
    Object.values(obj).forEach((v) => walkJsonLd(v, out));
  }
}

function typesOf(node: Record<string, any>): string[] {
  const t = node["@type"];
  if (typeof t === "string") return [t];
  if (Array.isArray(t)) return t.filter((x): x is string => typeof x === "string");
  return [];
}

function getOffers(nodes: any[]): any[] {
  const offers: any[] = [];
  for (const n of nodes) {
    if (typesOf(n).includes("Offer")) offers.push(n);
    if (n.offers && typeof n.offers === "object") {
      if (Array.isArray(n.offers)) offers.push(...n.offers.filter((x: any) => x && typeof x === "object"));
      else offers.push(n.offers);
    }
  }
  return offers;
}

function findRelativeImages(nodes: any[]): string[] {
  const bad: string[] = [];
  for (const n of nodes) {
    if ("image" in n) {
      const val = n.image;
      const vals: string[] = [];
      if (typeof val === "string") vals.push(val);
      else if (Array.isArray(val)) vals.push(...val.filter((x): x is string => typeof x === "string"));
      else if (val && typeof val === "object" && typeof val.url === "string") vals.push(val.url);
      for (const v of vals) if (v && !/^https?:\/\//.test(v)) bad.push(v.slice(0, 120));
    }
  }
  return bad;
}

function findTrackUrls(nodes: any[]): string[] {
  const bad: string[] = [];
  for (const n of nodes) {
    for (const key of ["url", "item"]) {
      const v = n[key];
      if (typeof v === "string" && /[?&](track|utm_[^=]+|sort_by|set_sorts|brands)=/.test(v)) bad.push(v.slice(0, 160));
    }
  }
  return bad;
}

function findShippingMisplacement(nodes: any[]): string[] {
  const hits: string[] = [];
  for (const n of nodes) {
    const sd = n.shippingDetails;
    if (sd && typeof sd === "object") {
      if (Array.isArray(sd)) {
        for (const item of sd) if (item && typeof item === "object" && "freeShippingThreshold" in item) hits.push("shippingDetails[].freeShippingThreshold");
      } else if ("freeShippingThreshold" in sd) hits.push("shippingDetails.freeShippingThreshold");
    }
  }
  return hits;
}

function rawBrowserSummary(parsed: ParsedPage): BrowserRendered {
  return {
    title: parsed.title,
    metaDescription: parsed.metaDescription,
    metaRobots: parsed.metaRobots,
    canonical: parsed.canonicals[0] ?? "",
    h1s: parsed.h1s,
    jsonldCount: parsed.ldBlocks.length,
    jsonldTypes: jsonLdTypesAndErrors(parsed.ldBlocks).types,
    cards: parsed.cardCount,
    productLinks: parsed.productLinkUnique,
  };
}

function browserDiffs(ptype: string, raw: BrowserRendered, rendered: BrowserRendered): Array<[string, string]> {
  const diffs: Array<[string, string]> = [];
  if (normText(raw.title) !== normText(rendered.title)) {
    diffs.push(["BR01", `原始='${raw.title.slice(0, 120)}' / 渲染='${rendered.title.slice(0, 120)}'`]);
  }
  const rawH1 = raw.h1s.filter((h) => h.text && !h.hidden).map((h) => normText(h.text));
  const renderedH1 = rendered.h1s.filter((h) => h.text && !h.hidden).map((h) => normText(h.text));
  if (JSON.stringify(rawH1) !== JSON.stringify(renderedH1)) {
    diffs.push(["BR02", `原始=${JSON.stringify(rawH1.slice(0, 3))} / 渲染=${JSON.stringify(renderedH1.slice(0, 3))}`]);
  }
  const rawTypes = [...new Set(raw.jsonldTypes)].sort();
  const renderedTypes = [...new Set(rendered.jsonldTypes)].sort();
  if (raw.jsonldCount !== rendered.jsonldCount || JSON.stringify(rawTypes) !== JSON.stringify(renderedTypes)) {
    diffs.push(["BR03", `原始 count=${raw.jsonldCount} types=${JSON.stringify(rawTypes)} / 渲染 count=${rendered.jsonldCount} types=${JSON.stringify(renderedTypes)}`]);
  }
  if (["category", "brand", "collection", "story"].includes(ptype)) {
    const rawCards = ptype === "collection" ? raw.productLinks : raw.cards;
    const renderedCards = ptype === "collection" ? rendered.productLinks : rendered.cards;
    if (rawCards !== renderedCards) {
      diffs.push(["BR04", `原始商品卡片/链接=${rawCards} / 渲染商品卡片/链接=${renderedCards}`]);
    }
  }
  return diffs;
}

function makeFinding(
  ruleId: string,
  passed: boolean,
  evidence: string,
  suggestionOverride?: string,
  metaMap: Record<string, RuleMeta> = RULE_META,
): Finding {
  const meta = metaMap[ruleId] ?? { title: ruleId, severity: "INFO" as Severity, owner: "待人工判断", suggestion: "请人工复核" };
  return {
    rule_id: ruleId,
    title: meta.title,
    severity: meta.severity,
    owner: meta.owner,
    passed,
    evidence,
    suggestion: suggestionOverride ?? meta.suggestion,
  };
}

export function analyzePage(
  url: string,
  raw: RawFetchResult,
  parsed: ParsedPage,
  robots: { found: boolean; disallow: string[] },
  crawliePage?: CrawliePage,
  crawlieIssues?: CrawlieIssue[],
  plugins: AuditPlugin[] = [],
): { summary: AuditSummary; findings: Finding[] } {
  const ptype = pageTypeOf(url);
  const findings: Finding[] = [];
  const metaMap: Record<string, RuleMeta> = { ...RULE_META };
  for (const plugin of plugins) {
    if (plugin.rules) Object.assign(metaMap, plugin.rules);
  }
  const add = (ruleId: string, ok: boolean, evidence: string) => findings.push(makeFinding(ruleId, ok, evidence, undefined, metaMap));

  add("G01", raw.status === 200, `HTTP ${raw.status}`);
  add("G02", raw.hops <= 1, raw.chain || `HTTP ${raw.status} ${url}`);
  const finalUrl = raw.finalUrl || url;
  let finalPath = "/";
  let origPath = "/";
  try {
    finalPath = new URL(finalUrl).pathname.replace(/\/+$/, "") || "/";
    origPath = new URL(url).pathname.replace(/\/+$/, "") || "/";
  } catch {
    // ignore
  }
  const finalisHome = ["/", "/us/en", "/us/ko", "/us/ja", "/us/zht", "/us/zh"].includes(finalPath);
  const origIsHome = ["/", "/us/en"].includes(origPath);
  add("G04", !(finalisHome && !origIsHome), `${url} -> ${finalUrl}`);
  add("G80", !robotsBlocks(url, robots), `robots.txt disallow=${JSON.stringify(robots.disallow.slice(0, 10))}`);

  const title = parsed.title;
  const desc = parsed.metaDescription;
  const robotsMeta = parsed.metaRobots;
  const canonical = parsed.canonicals[0] ?? "";
  const visibleH1 = parsed.h1s.filter((h) => h.text && !h.hidden);
  add("G10", !!title.trim(), `title='${title.slice(0, 120)}'`);
  add("G11", visibleH1.length === 1, `h1_count=${parsed.h1s.length}, visible=${visibleH1.length}, texts=${JSON.stringify(parsed.h1s.map((h) => h.text.slice(0, 80)))}`);
  if (parsed.h1s.length > 0) {
    add("G12", parsed.h1s.every((h) => h.text && !h.hidden), `hidden/short h1=${JSON.stringify(parsed.h1s.filter((h) => h.hidden || !h.text))}`);
  } else {
    add("G12", false, "没有 H1");
  }
  add("G13", parsed.canonicals.length === 1, `canonical=${JSON.stringify(parsed.canonicals)}`);
  if (canonical) add("G14", canonicalEqualsUrl(canonical, url), `canonical=${canonical} current=${url}`);
  else add("G14", false, "canonical 为空");
  add("G16", !!desc.trim(), `len=${desc.length}`);
  add("G17", desc.length <= 160, `meta description 长度=${desc.length}`);
  add("G19", !robotsMeta.includes("noindex"), `meta robots='${robotsMeta || "(空)"}'`);
  add("G20", !!parsed.lang, `lang='${parsed.lang}'`);
  add("G21", ["og:title", "og:description", "og:image", "og:url"].every((k) => k in parsed.og), `og keys=${JSON.stringify(Object.keys(parsed.og))}`);
  add("G22", Object.keys(parsed.twitter).some((k) => k.startsWith("twitter:")), `twitter keys=${JSON.stringify(Object.keys(parsed.twitter))}`);
  if (!["category", "collection", "other", "home"].includes(ptype)) {
    const hasXDefault = parsed.hreflangs.some((h) => h.hreflang.toLowerCase() === "x-default");
    add("G23", parsed.hreflangs.length > 0 && hasXDefault, `hreflang_count=${parsed.hreflangs.length}, x_default=${hasXDefault}`);
  } else {
    findings.push(makeFinding("G23", true, "该页面类型默认单语，hreflang 可选"));
  }

  add("G30", parsed.wordCount > 30, `原始 HTML 可见词数=${parsed.wordCount}, bytes=${raw.bytes}`);

  if (["category", "brand", "collection"].includes(ptype)) {
    const effectiveCards = parsed.cardCount > 0 ? parsed.cardCount : parsed.productLinkUnique;
    const detail = `data-qa-itemcard=${parsed.cardCount}, item_number=${parsed.itemNumbers.length}, name_nodes=${parsed.nameNodes}, price_nodes=${parsed.priceNodes}, unique_product_links=${parsed.productLinkUnique}`;
    add("G31", effectiveCards > 0, detail);
    if (ptype === "category" || ptype === "brand") {
      add("G32", parsed.paginationPages.length > 0, `HTML 中分页链接=${JSON.stringify(parsed.paginationPages.slice(0, 10))}`);
    }
  }

  if (ptype === "pdp" && raw.status === 200) {
    const soft = parsed.h1s.length === 0 && title.trim().length <= 10;
    add("G05", !soft, `title='${title}', h1_count=${parsed.h1s.length}, word_count=${parsed.wordCount}`);
    add("G06", parsed.h1s.length > 0 || parsed.wordCount > 100, `h1_count=${parsed.h1s.length}, word_count=${parsed.wordCount}`);
  }

  const currentUrl = (() => {
    try { return new URL(url); } catch { return null; }
  })();
  const pageParam = currentUrl?.searchParams.get("page");
  const pageNo = pageParam && /^\d+$/.test(pageParam) ? parseInt(pageParam, 10) : 1;
  if (canonical) {
    try {
      const c = new URL(canonical);
      const qKeys = Array.from(new Set(Array.from(c.searchParams.keys())));
      if (pageNo === 1) {
        const badQ = qKeys.filter((k) => k !== "page");
        add("G40", badQ.length === 0, `canonical=${canonical}, 非法参数=${JSON.stringify(badQ)}`);
      } else {
        const badQ = qKeys.filter((k) => k !== "page");
        const ok = c.searchParams.get("page") === String(pageNo) && badQ.length === 0;
        add("G41", ok, `page=${pageNo}, canonical=${canonical}, 非法参数=${JSON.stringify(badQ)}`);
      }
    } catch {
      // ignore
    }
  }

  // JSON-LD
  const ldInfo = jsonLdTypesAndErrors(parsed.ldBlocks);
  add("G50", parsed.invalidLd.length === 0, `invalid_blocks=${JSON.stringify(parsed.invalidLd.slice(0, 3))}`);
  add("G51", ldInfo.missingContext.length === 0, `missing @context=${JSON.stringify(ldInfo.missingContext.slice(0, 5))}`);
  const nodes: any[] = [];
  for (const block of parsed.ldBlocks) {
    try { walkJsonLd(JSON.parse(block), nodes); } catch { /* ignore */ }
  }
  const emptyFields: string[] = [];
  for (const n of nodes) {
    for (const key of ["name", "image", "url", "price", "priceCurrency", "availability"]) {
      if (key in n && (n[key] === null || n[key] === "")) emptyFields.push(`${JSON.stringify(typesOf(n))}.${key}`);
    }
  }
  add("G52", emptyFields.length === 0, `empty fields=${JSON.stringify(emptyFields.slice(0, 8))}`);

  const products = nodes.filter((n) => typesOf(n).includes("Product"));
  if (products.length > 0) {
    const badProducts: string[] = [];
    for (const p of products) if (!p.name || !p.image) badProducts.push(`name/image missing: ${p.name}`);
    add("G54", badProducts.length === 0, `products=${products.length}, issues=${JSON.stringify(badProducts.slice(0, 3))}`);
    const offers = getOffers(products);
    const badOffers: string[] = [];
    for (const o of offers) {
      const missing = ["price", "priceCurrency", "availability", "url", "priceValidUntil"].filter((k) => !o[k]);
      if (missing.length > 0) badOffers.push(`${JSON.stringify(typesOf(o).length ? typesOf(o) : ["Offer"])} missing ${JSON.stringify(missing)}`);
    }
    add("G55", badOffers.length === 0, `offers=${offers.length}, issues=${JSON.stringify(badOffers.slice(0, 5))}`);
  } else {
    findings.push(makeFinding("G54", true, "页面没有 Product 实体"));
    findings.push(makeFinding("G55", true, "页面没有 offers 实体"));
  }
  const relImgs = findRelativeImages(nodes);
  add("G56", relImgs.length === 0, `relative images=${JSON.stringify(relImgs.slice(0, 5))}`);
  const trackUrls = findTrackUrls(nodes);
  add("G57", trackUrls.length === 0, `track urls=${JSON.stringify(trackUrls.slice(0, 5))}`);

  const faqNodes = nodes.filter((n) => typesOf(n).includes("FAQPage"));
  if (faqNodes.length > 0) {
    const faqMissing: string[] = [];
    const visibleText = parsed.bodyText.toLowerCase();
    for (const faq of faqNodes) {
      const qNodes: any[] = [];
      walkJsonLd(faq, qNodes);
      for (const q of qNodes) {
        if (typesOf(q).includes("Question") && q.name) {
          const qname = String(q.name).replace(/\s+/g, " ").trim().toLowerCase();
          if (qname.length > 10 && !visibleText.includes(qname.slice(0, 60))) faqMissing.push(qname.slice(0, 80));
        }
      }
    }
    add("G58", faqMissing.length === 0, `visible mismatch=${JSON.stringify(faqMissing.slice(0, 5))}`);
  } else {
    findings.push(makeFinding("G58", true, "页面没有 FAQPage 实体"));
  }
  const badDates: string[] = [];
  for (const n of nodes) {
    for (const key of ["datePublished", "dateModified"]) {
      if (key in n && n[key] && !/^\d{4}-\d{2}-\d{2}([T ]\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:?\d{2})?)?$/.test(String(n[key]))) {
        badDates.push(`${key}=${n[key]}`);
      }
    }
  }
  add("G59", badDates.length === 0, `bad dates=${JSON.stringify(badDates.slice(0, 5))}`);

  add("G70", parsed.httpAssets.length === 0, `http assets=${parsed.httpAssets.length}, sample=${JSON.stringify(parsed.httpAssets.slice(0, 3))}`);
  const size = raw.bytes;
  add("G72", size <= 500_000 && parsed.nextFBytes <= 250_000, `html=${size} bytes, __next_f=${parsed.nextFBytes} bytes (${parsed.nextFBlocks} blocks)`);

  // 插件规则（例如亚米规则包）
  const pluginCtx = {
    url,
    pageType: ptype,
    raw,
    parsed,
    robotsMeta,
    canonical,
    search: currentUrl?.search ?? "",
    pageNo,
    jsonLdNodes: nodes,
    products,
    add: (ruleId: string, ok: boolean, evidence: string, suggestion?: string) =>
      findings.push(makeFinding(ruleId, ok, evidence, suggestion, metaMap)),
  };
  for (const plugin of plugins) {
    if (plugin.domains && plugin.domains.length > 0) {
      let host = "";
      try { host = new URL(url).host.toLowerCase(); } catch { /* ignore */ }
      const matched = plugin.domains.some((d) => host === d || host.endsWith(`.${d}`));
      if (!matched) continue;
    }
    plugin.evaluate(pluginCtx);
  }

  // crawlie issues
  for (const issue of crawlieIssues ?? []) {
    const rule = issue.rule ?? "";
    const mapped = CRAWLIE_KEEP_RULES[rule];
    if (!mapped) continue;
    const detail = issue.detail ?? issue.title ?? "";
    if (findings.some((f) => f.rule_id === mapped && f.evidence === detail)) continue;
    findings.push(makeFinding(mapped, false, detail, undefined, metaMap));
  }

  const errors = findings.filter((f) => !f.passed && f.severity === "ERROR").length;
  const warnings = findings.filter((f) => !f.passed && f.severity === "WARN").length;
  const summary: AuditSummary = {
    url,
    pageType: ptype,
    status: raw.status,
    hops: raw.hops,
    title,
    h1: visibleH1.length,
    metaLen: desc.length,
    canonical,
    cards: ptype === "collection" && parsed.cardCount === 0 ? parsed.productLinkUnique : parsed.cardCount,
    jsonld: parsed.ldBlocks.length,
    errors,
    warnings,
    conclusion: errors === 0 && warnings === 0 ? "通过" : errors > 0 ? "需修复" : "有建议",
  };
  return { summary, findings };
}

function extractLinkTarget(detail: string): string | null {
  const match = detail.match(/https?:\/\/[^\s"'<>]+/);
  return match ? match[0] : null;
}

async function verifyBrokenLink(target: string): Promise<{ confirmed: boolean; status: number }> {
  try {
    const resp = await fetch(target, {
      method: "GET",
      redirect: "follow",
      headers: {
        "User-Agent": DEFAULT_UA,
        Accept: "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
      },
      signal: AbortSignal.timeout(12000),
    });
    return { confirmed: resp.status === 404 || resp.status === 410, status: resp.status };
  } catch {
    return { confirmed: false, status: 0 };
  }
}

async function filterBrokenLinks(findings: Finding[]): Promise<Finding[]> {
  const cache = new Map<string, boolean>();
  const result: Finding[] = [];
  for (const finding of findings) {
    if (finding.rule_id !== "C-BROKEN-LINK" || finding.passed) {
      result.push(finding);
      continue;
    }
    const target = extractLinkTarget(finding.evidence);
    if (!target) {
      result.push(finding);
      continue;
    }
    if (!cache.has(target)) {
      // crawlie 已明确报 404/410 的保留；ERR/超时/被站点风控拦截的必须自己复核，只有 404/410 才判失效
      const explicit404 = /^\s*(404|410)\b/.test(finding.evidence);
      const verified = explicit404 ? { confirmed: true, status: Number(finding.evidence.trim().slice(0, 3)) } : await verifyBrokenLink(target);
      cache.set(target, verified.confirmed);
      if (verified.confirmed) {
        result.push({ ...finding, evidence: `${explicit404 ? finding.evidence : `${verified.status} → ${target}`}（已复核）` });
      }
      continue;
    }
    if (cache.get(target)) result.push(finding);
  }
  return result;
}

async function collectBrowserWithRetry(url: string, options: AuditOptions) {
  let lastError: unknown;
  for (let attempt = 1; attempt <= 2; attempt++) {
    try {
      return await collectRendered(url, {
        bin: options.egoBrowserBin,
        screenshotDir: options.screenshotDir,
        includeDataUrl: false,
      });
    } catch (err) {
      lastError = err;
      console.error(`[browser] 第 ${attempt} 次浏览器复核失败 ${url}: ${err instanceof Error ? err.message : String(err)}`);
      if (attempt < 2) await new Promise((resolve) => setTimeout(resolve, 1000));
    }
  }
  throw lastError;
}

async function checkPagination(
  url: string,
  ptype: string,
  parsed: ParsedPage,
  pageNo: number,
  ua: string,
): Promise<{ findings: Finding[]; info: PaginationInfo }> {
  const info: PaginationInfo = { checked: false, pageNumbers: parsed.paginationPages };
  const pageNumbers = parsed.paginationPages
    .map((n) => parseInt(n, 10))
    .filter((n) => Number.isFinite(n) && n > 1)
    .sort((a, b) => a - b);

  if (!["category", "brand", "collection"].includes(ptype) || pageNo !== 1 || pageNumbers.length === 0) {
    return { findings: [], info };
  }

  info.checked = true;
  const nextPage = pageNumbers[0];
  const nextUrlObj = new URL(url);
  nextUrlObj.searchParams.set("page", String(nextPage));
  const page2Url = nextUrlObj.toString();
  info.page2Url = page2Url;

  const findings: Finding[] = [];
  findings.push(makeFinding("P01", pageNumbers.includes(2), `分页页码=${JSON.stringify(parsed.paginationPages)}，第2页链接存在=${pageNumbers.includes(2)}`));

  const raw2 = await fetchRaw(page2Url, ua);
  if (!raw2.ok) {
    info.error = raw2.error;
    info.page2Status = 0;
    findings.push(makeFinding("P02", false, `第2页请求失败: ${raw2.error}`));
    for (const id of ["P03", "P04", "P05"]) findings.push(makeFinding(id, false, "第2页无法获取"));
    return { findings, info };
  }

  const parsed2 = parseLivePage(raw2.html || "");
  const h1_2 = parsed2.h1s.filter((h) => h.text && !h.hidden);
  const canonical2 = parsed2.canonicals[0] ?? "";
  const ldInfo2 = jsonLdTypesAndErrors(parsed2.ldBlocks);
  const card2 = parsed2.cardCount > 0 ? parsed2.cardCount : parsed2.productLinkUnique;
  const itemsChanged =
    parsed.itemNumbers.length > 0 && parsed2.itemNumbers.length > 0
      ? JSON.stringify(parsed.itemNumbers) !== JSON.stringify(parsed2.itemNumbers)
      : parsed.title !== parsed2.title || parsed.wordCount !== parsed2.wordCount;

  info.page2Status = raw2.status;
  info.page2Title = parsed2.title;
  info.page2MetaDescriptionLen = parsed2.metaDescription.length;
  info.page2H1Count = h1_2.length;
  info.page2Canonical = canonical2;
  info.page2JsonLdCount = parsed2.ldBlocks.length;
  info.page2JsonLdTypes = ldInfo2.types;
  info.page2CardCount = card2;
  info.page2ItemsChanged = itemsChanged;

  const samePage = canonicalEqualsUrl(raw2.finalUrl, page2Url) || raw2.finalUrl === page2Url;
  findings.push(
    makeFinding(
      "P02",
      raw2.status === 200 && samePage && card2 > 0 && itemsChanged,
      `HTTP ${raw2.status}, finalUrl=${raw2.finalUrl}, 商品数=${card2}, 商品列表变化=${itemsChanged}`,
    ),
  );
  findings.push(
    makeFinding(
      "P03",
      Boolean(parsed2.title.trim()) && parsed2.metaDescription.trim().length > 0 && h1_2.length === 1,
      `Title='${parsed2.title.slice(0, 100)}', Meta Description 长度=${parsed2.metaDescription.length}, 可见 H1 数量=${h1_2.length}`,
    ),
  );

  let canonicalOk = false;
  let badQuery: string[] = [];
  if (canonical2) {
    try {
      const c = new URL(canonical2);
      badQuery = Array.from(new Set(Array.from(c.searchParams.keys()))).filter((k) => k !== "page");
      canonicalOk = canonicalEqualsUrl(canonical2, page2Url) && c.searchParams.get("page") === String(nextPage) && badQuery.length === 0;
    } catch {
      canonicalOk = false;
    }
  }
  findings.push(makeFinding("P04", canonicalOk, `page2 canonical=${canonical2 || "(空)"}, 非法参数=${JSON.stringify(badQuery)}`));

  const schemaOk = parsed2.ldBlocks.length > 0 && parsed2.invalidLd.length === 0 && ldInfo2.missingContext.length === 0;
  findings.push(
    makeFinding(
      "P05",
      schemaOk,
      `JSON-LD=${parsed2.ldBlocks.length}, types=${JSON.stringify(ldInfo2.types.slice(0, 10))}, invalid=${JSON.stringify(parsed2.invalidLd)}, missingContext=${JSON.stringify(ldInfo2.missingContext)}`,
    ),
  );

  return { findings, info };
}

export async function runAudit(url: string, options: AuditOptions = {}): Promise<AuditResult> {
  const ua = options.ua ?? DEFAULT_UA;
  const raw = await fetchRaw(url, ua);
  if (!raw.ok && raw.error === "TooManyRedirects") {
    const ptype = pageTypeOf(url);
    const findings = [makeFinding("G03", false, raw.error), makeFinding("G01", false, raw.error)];
    const summary: AuditSummary = { url, pageType: ptype, status: 0, hops: raw.hops, title: "", h1: 0, metaLen: 0, canonical: "", cards: 0, jsonld: 0, errors: 2, warnings: 0, conclusion: "无法访问" };
    return { summary, findings };
  }
  const parsed = parseLivePage(raw.html || "");
  const robots = await fetchRobots(url);

  let crawliePage: CrawliePage | undefined;
  let crawlieIssues: CrawlieIssue[] | undefined;
  let crawlieSummary: unknown;
  if (options.useCrawlie !== false) {
    const crawlie = await runCrawlie([url], { bin: options.crawlieBin, probeBots: options.probeBots });
    if (crawlie) {
      crawliePage = crawlie.pages.find((p) => p.url === url || p.finalUrl === url || p.url === raw.finalUrl || p.finalUrl === raw.finalUrl);
      crawlieIssues = crawlie.issues.filter((i) => i.url === url || i.url === raw.finalUrl);
      crawlieSummary = crawlie.summary;
    }
  }

  const { summary, findings } = analyzePage(url, raw, parsed, robots, crawliePage, crawlieIssues, options.plugins);
  const result: AuditResult = { summary, findings: await filterBrokenLinks(findings), crawlieSummary };

  const currentUrl = (() => {
    try { return new URL(url); } catch { return null; }
  })();
  const pageParam = currentUrl?.searchParams.get("page");
  const pageNo = pageParam && /^\d+$/.test(pageParam) ? parseInt(pageParam, 10) : 1;

  if (parsed.paginationPages.some((n) => parseInt(n, 10) > 1)) {
    const pagination = await checkPagination(url, summary.pageType, parsed, pageNo, ua);
    result.findings.push(...pagination.findings);
    result.pagination = pagination.info;
  }

  if (options.useBrowser) {
    try {
      const browser = await collectBrowserWithRetry(url, options);
      const rawB = rawBrowserSummary(parsed);
      const diffs = browserDiffs(summary.pageType, rawB, browser.rendered);
      for (const [ruleId, evidence] of diffs) result.findings.push(makeFinding(ruleId, false, evidence));
      result.browser = browser;
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[browser] 浏览器复核最终失败 ${url}: ${message}`);
      result.findings.push(makeFinding("BR00", false, message));
    }
  }

  result.summary.errors = result.findings.filter((f) => !f.passed && f.severity === "ERROR").length;
  result.summary.warnings = result.findings.filter((f) => !f.passed && f.severity === "WARN").length;
  result.summary.conclusion = result.summary.errors > 0 ? "需修复" : result.summary.warnings > 0 ? "有建议" : "通过";

  return result;
}

export interface BatchResult {
  results: AuditResult[];
  findings: Finding[];
}

export async function runBatch(urls: string[], options: AuditOptions = {}): Promise<BatchResult> {
  const results: AuditResult[] = [];
  const allFindings: Finding[] = [];
  for (const url of urls) {
    const r = await runAudit(url, options);
    results.push(r);
    allFindings.push(...r.findings);
  }
  return { results, findings: allFindings };
}

export { RULE_META };
