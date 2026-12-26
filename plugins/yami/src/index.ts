import type { AuditPlugin, RuleContext, RuleMeta } from "@argus/core";

export const yamiRuleMeta: Record<string, RuleMeta> = {
  Y01: { title: "Story H1 占位", severity: "ERROR", owner: "前端", suggestion: "移除隐藏的写死 H1，由正文提供唯一 H1。" },
  Y02: { title: "Story 自定义组件 SSR", severity: "ERROR", owner: "前端", suggestion: "自定义组件正文需要服务端渲染。" },
  Y04: { title: "商品卡片节点", severity: "ERROR", owner: "前端", suggestion: "列表页原始 HTML 需有 data-qa-itemcard 商品卡片及名称/价格节点。" },
  Y05: { title: "页面正文 SSR", severity: "ERROR", owner: "前端", suggestion: "禁用 JS 的原始 HTML 应能看到正文与商品卡片。" },
  Y10: { title: "分类/品牌分页 canonical", severity: "ERROR", owner: "前端/后端", suggestion: "第 2 页起 canonical 自引用且只保留 page。" },
  Y11: { title: "筛选组合页 noindex", severity: "WARN", owner: "前端/后端", suggestion: "多维筛选组合页使用 noindex, follow。" },
  Y20: { title: "集合页伪商品", severity: "ERROR", owner: "后端 ec-seo", suggestion: "删除 name='Collection Products' 的伪 Product 与对应 Review。" },
  Y21: { title: "ItemList 图片绝对地址", severity: "ERROR", owner: "后端 ec-seo", suggestion: "ItemList 的 image 使用 https:// 绝对地址。" },
  Y22: { title: "ItemList URL 去掉 track", severity: "ERROR", owner: "后端 ec-seo", suggestion: "ItemList 的 url 只保留规范商品路径。" },
  Y23: { title: "免邮字段位置", severity: "WARN", owner: "后端 ec-seo", suggestion: "freeShippingThreshold 放到 shippingRateSettings。" },
  Y40: { title: "商品标题特殊字符", severity: "WARN", owner: "内容/商品数据", suggestion: "清理中文全角括号和未经授权促销语。" },
  Y43: { title: "RSC 载荷", severity: "INFO", owner: "前端", suggestion: "精简服务端传给客户端的冗余字段。" },
};

function typesOf(node: Record<string, any>): string[] {
  const t = node["@type"];
  if (typeof t === "string") return [t];
  if (Array.isArray(t)) return t.filter((x): x is string => typeof x === "string");
  return [];
}

function walk(value: unknown, out: any[]): void {
  if (Array.isArray(value)) {
    value.forEach((v) => walk(v, out));
    return;
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, any>;
    out.push(obj);
    Object.values(obj).forEach((v) => walk(v, out));
  }
}

function findShippingMisplacement(nodes: any[]): string[] {
  const hits: string[] = [];
  for (const n of nodes) {
    const sd = n.shippingDetails;
    if (sd && typeof sd === "object") {
      if (Array.isArray(sd)) {
        for (const item of sd) {
          if (item && typeof item === "object" && "freeShippingThreshold" in item) hits.push("shippingDetails[].freeShippingThreshold");
        }
      } else if ("freeShippingThreshold" in sd) {
        hits.push("shippingDetails.freeShippingThreshold");
      }
    }
  }
  return hits;
}

export function evaluateYami(ctx: RuleContext): void {
  const { url, pageType: ptype, parsed, robotsMeta, canonical, search, pageNo, jsonLdNodes: nodes, products, add } = ctx;

  if (["category", "brand"].includes(ptype)) {
    const ok =
      parsed.cardCount > 0 &&
      parsed.itemNumbers.length === parsed.cardCount &&
      parsed.nameNodes >= parsed.cardCount &&
      parsed.priceNodes >= parsed.cardCount;
    add(
      "Y04",
      ok,
      `data-qa-itemcard=${parsed.cardCount}, item_number=${parsed.itemNumbers.length}, name_nodes=${parsed.nameNodes}, price_nodes=${parsed.priceNodes}, unique_product_links=${parsed.productLinkUnique}`,
    );
  } else if (ptype === "collection") {
    const ok = parsed.cardCount > 0 ? parsed.nameNodes >= parsed.cardCount && parsed.priceNodes >= parsed.cardCount : parsed.productLinkUnique > 0;
    add(
      "Y04",
      ok,
      `data-qa-itemcard=${parsed.cardCount}, item_number=${parsed.itemNumbers.length}, name_nodes=${parsed.nameNodes}, price_nodes=${parsed.priceNodes}, unique_product_links=${parsed.productLinkUnique}`,
    );
  }

  if (ptype === "story") {
    const visibleH1 = parsed.h1s.filter((h) => h.text && !h.hidden);
    const h1Texts = parsed.h1s.map((h) => h.text);
    add(
      "Y01",
      visibleH1.length === 1 && h1Texts.some((t) => t.toLowerCase() !== "yami"),
      `H1=${JSON.stringify(h1Texts)}`,
    );
    add("Y02", parsed.wordCount > 150, `word_count=${parsed.wordCount}`);
  }

  if (parsed.internalBadLocale.length > 0) {
    add("Y05", false, `疑似缺少语言前缀的站内链接=${JSON.stringify(parsed.internalBadLocale.slice(0, 5))}`, "检查站内导航链接是否应带 /us/en/ 前缀。");
  }

  if (canonical && pageNo >= 2) {
    try {
      const c = new URL(canonical);
      const badQ = Array.from(new Set(Array.from(c.searchParams.keys()))).filter((k) => k !== "page");
      const ok = c.searchParams.get("page") === String(pageNo) && badQ.length === 0;
      add("Y10", ok, `page=${pageNo}, canonical=${canonical}, 非法参数=${JSON.stringify(badQ)}`);
    } catch {
      add("Y10", false, `canonical 无法解析: ${canonical}`);
    }
  }

  const searchParams = new URLSearchParams(search);
  if (searchParams.has("page") && ["brands", "sort_by", "set_sorts"].some((k) => searchParams.has(k))) {
    add("Y11", robotsMeta.includes("noindex"), `query=${search}, robots='${robotsMeta}'`);
  }

  if (ptype === "collection") {
    const fake = products.filter((p) => String(p.name ?? "").trim().toLowerCase() === "collection products");
    add("Y20", fake.length === 0, `fake products=${fake.length}`);
  }

  if (["collection", "category", "brand"].includes(ptype)) {
    const itemLists = nodes.filter((n) => typesOf(n).includes("ItemList"));
    const badIlImages: string[] = [];
    const badIlUrls: string[] = [];
    for (const il of itemLists) {
      if (!Array.isArray(il.itemListElement)) continue;
      for (const item of il.itemListElement) {
        const node = item && typeof item === "object" ? item.item : undefined;
        if (node && typeof node === "object") {
          const img = node.image;
          if (typeof img === "string" && img && !/^https?:\/\//.test(img)) badIlImages.push(img.slice(0, 120));
          if (Array.isArray(img)) {
            badIlImages.push(...img.filter((x: any) => typeof x === "string" && !/^https?:\/\//.test(x)).slice(0, 2));
          }
          if (typeof node.url === "string" && /[?&]track=/.test(node.url)) badIlUrls.push(node.url.slice(0, 160));
        }
        if (item && typeof item === "object" && typeof item.url === "string" && /[?&]track=/.test(item.url)) {
          badIlUrls.push(item.url.slice(0, 160));
        }
      }
    }
    add("Y21", badIlImages.length === 0, `relative ItemList images=${JSON.stringify(badIlImages.slice(0, 5))}`);
    add("Y22", badIlUrls.length === 0, `track urls=${JSON.stringify(badIlUrls.slice(0, 5))}`);
  }

  const shippingBad = findShippingMisplacement(nodes);
  add("Y23", shippingBad.length === 0, `misplaced=${JSON.stringify(shippingBad.slice(0, 5))}`);

  if (ptype === "pdp" || ptype === "story") {
    const bracket = /[【】]/.test(parsed.title);
    add("Y40", !bracket, `title 含全角括号=${bracket}`);
  }

  add("Y43", parsed.nextFBytes <= 250_000, `__next_f=${parsed.nextFBytes} bytes`);

  // 显式参考 url 防止未使用告警（未来插件可按域名/路径扩展）
  void url;
}

export const yamiPlugin: AuditPlugin = {
  name: "yami",
  version: "0.1.0",
  domains: ["yami.com", "yamibuy.com"],
  rules: yamiRuleMeta,
  evaluate: evaluateYami,
};

export default yamiPlugin;
