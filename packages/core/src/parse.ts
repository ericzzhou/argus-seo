import * as cheerio from "cheerio";
import type { H1Info, ParsedPage } from "./types.js";

export function parseLivePage(html: string): ParsedPage {
  const $: cheerio.CheerioAPI = cheerio.load(html);

  const title = $("title").first().text().trim();
  const metaDescription = $('meta[name="description"]').first().attr("content")?.trim() ?? "";
  const metaRobots = $('meta[name="robots"]').first().attr("content")?.trim().toLowerCase() ?? "";

  const og: Record<string, string> = {};
  $('meta[property^="og:"]').each((_, el) => {
    const key = $(el).attr("property");
    const value = $(el).attr("content");
    if (key && value !== undefined) og[key.toLowerCase()] = value;
  });
  const twitter: Record<string, string> = {};
  $('meta[name^="twitter:"]').each((_, el) => {
    const key = $(el).attr("name");
    const value = $(el).attr("content");
    if (key && value !== undefined) twitter[key.toLowerCase()] = value;
  });

  const canonicals: string[] = [];
  const hreflangs: Array<{ hreflang: string; href: string }> = [];
  $("link").each((_, el) => {
    const rel = ($(el).attr("rel") ?? "").toLowerCase().split(/\s+/);
    const href = $(el).attr("href") ?? "";
    if (rel.includes("canonical")) canonicals.push(href);
    if (rel.includes("alternate")) {
      const hl = $(el).attr("hreflang") ?? $(el).attr("hrefLang");
      if (hl) hreflangs.push({ hreflang: hl, href });
    }
  });

  const lang = $("html").first().attr("lang")?.trim() ?? "";

  const h1s: H1Info[] = [];
  $("h1").each((_, el) => {
    const $el = $(el);
    const style = ($el.attr("style") ?? "").replace(/\s+/g, "").toLowerCase();
    const hidden =
      $el.attr("hidden") !== undefined ||
      $el.attr("aria-hidden")?.toLowerCase() === "true" ||
      style.includes("display:none") ||
      style.includes("visibility:hidden");
    const text = $el.text().replace(/\s+/g, " ").trim();
    h1s.push({ text, hidden });
  });

  const ldBlocks: string[] = [];
  const invalidLd: string[] = [];
  $('script[type="application/ld+json"]').each((_, el) => {
    const raw = $(el).html()?.trim() ?? "";
    if (!raw) return;
    ldBlocks.push(raw);
    try {
      JSON.parse(raw);
    } catch (err) {
      invalidLd.push(err instanceof Error ? err.message.slice(0, 120) : "parse error");
    }
  });

  const cardCount = $("[data-qa-itemcard]").length;
  const itemNumbers = $("[data-item_number]")
    .map((_, el) => $(el).attr("data-item_number") ?? "")
    .get()
    .filter(Boolean);
  const nameNodes = $("[data-qa-itemcard-name-txt]").length;
  const priceNodes = $("[data-qa-itemcard-price-txt]").length;

  const productLinks = $('a[href*="/us/en/p/"]')
    .map((_, el) => $(el).attr("href") ?? "")
    .get()
    .map((href) => href.split("?")[0])
    .filter(Boolean);
  const productLinkUnique = new Set(productLinks).size;

  const bodyText = $("body").text().replace(/\s+/g, " ").trim();
  const wordCount = (bodyText.match(/[A-Za-z0-9]+/g) ?? []).length;

  let nextFBytes = 0;
  let nextFBlocks = 0;
  $("script").each((_, el) => {
    const content = $(el).html() ?? "";
    if (content.includes("__next_f")) {
      nextFBytes += content.length;
      nextFBlocks += 1;
    }
  });

  const httpAssets = Array.from(html.matchAll(/(?:src|href)="(http:\/\/[^"]+)"/gi))
    .map((m) => m[1])
    .filter((url) => !url.toLowerCase().includes(" xmlns"));

  const internalBadLocale: string[] = [];
  for (const m of html.matchAll(/href="(\/[^"#?]+)/g)) {
    const href = m[1];
    if (
      href.startsWith("//") ||
      href.startsWith("/us/") ||
      href.startsWith("/api/") ||
      href.startsWith("/ecapi/") ||
      href.startsWith("/_next") ||
      href.startsWith("/static") ||
      href.startsWith("/images")
    ) {
      continue;
    }
    const lastSegment = href.split("/").pop() ?? "";
    if (lastSegment.includes(".")) continue;
    if (!internalBadLocale.includes(href)) internalBadLocale.push(href);
  }

  const paginationPageSet = new Set<string>();
  $("a[href]").each((_, el) => {
    const href = $(el).attr("href") ?? "";
    const match = href.match(/[?&]page=(\d+)/);
    if (match) paginationPageSet.add(match[1]);
  });
  const paginationPages = Array.from(paginationPageSet);

  return {
    title,
    metaDescription,
    metaRobots,
    og,
    twitter,
    canonicals,
    hreflangs,
    lang,
    h1s,
    ldBlocks,
    invalidLd,
    cardCount,
    itemNumbers,
    nameNodes,
    priceNodes,
    productLinkCount: productLinks.length,
    productLinkUnique,
    wordCount,
    bodyText,
    nextFBytes,
    nextFBlocks,
    httpAssets,
    internalBadLocale,
    paginationPages,
  };
}

export function jsonLdTypesAndErrors(blocks: string[]): {
  types: string[];
  missingContext: string[];
  errors: string[];
} {
  const types = new Set<string>();
  const missingContext: string[] = [];
  const errors: string[] = [];

  function walk(value: unknown) {
    if (Array.isArray(value)) {
      value.forEach(walk);
      return;
    }
    if (value && typeof value === "object") {
      const obj = value as Record<string, unknown>;
      const t = obj["@type"];
      if (typeof t === "string") types.add(t);
      else if (Array.isArray(t)) t.forEach((x) => typeof x === "string" && types.add(x));
      Object.values(obj).forEach(walk);
    }
  }

  for (const block of blocks) {
    try {
      const obj = JSON.parse(block);
      if (obj && typeof obj === "object" && !Array.isArray(obj)) {
        const map = obj as Record<string, unknown>;
        if (!("@context" in map) && !("@graph" in map)) missingContext.push("top-level entity");
      }
      walk(obj);
    } catch (err) {
      errors.push(err instanceof Error ? err.message.slice(0, 120) : "parse error");
    }
  }
  return { types: Array.from(types), missingContext, errors };
}
