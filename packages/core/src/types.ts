export type Severity = "ERROR" | "WARN" | "INFO";

export interface Finding {
  rule_id: string;
  title: string;
  severity: Severity;
  passed: boolean;
  evidence: string;
  suggestion: string;
}

export interface RuleMeta {
  title: string;
  severity: Severity;
  suggestion: string;
}

export interface RawFetchResult {
  ok: boolean;
  status: number;
  finalUrl: string;
  hops: number;
  chain: string;
  html: string;
  bytes: number;
  error?: string;
  contentType?: string;
}

export interface H1Info {
  text: string;
  hidden: boolean;
}

export interface ParsedPage {
  title: string;
  metaDescription: string;
  metaRobots: string;
  og: Record<string, string>;
  twitter: Record<string, string>;
  canonicals: string[];
  hreflangs: Array<{ hreflang: string; href: string }>;
  lang: string;
  h1s: H1Info[];
  ldBlocks: string[];
  invalidLd: string[];
  cardCount: number;
  itemNumbers: string[];
  nameNodes: number;
  priceNodes: number;
  productLinkCount: number;
  productLinkUnique: number;
  wordCount: number;
  bodyText: string;
  nextFBytes: number;
  nextFBlocks: number;
  httpAssets: string[];
  internalBadLocale: string[];
  paginationPages: string[];
}

export interface BrowserRendered {
  title: string;
  metaDescription: string;
  metaRobots: string;
  canonical: string;
  h1s: H1Info[];
  jsonldCount: number;
  jsonldTypes: string[];
  cards: number;
  productLinks: number;
}

export interface BrowserResult {
  rendered: BrowserRendered;
  screenshotPath: string;
  screenshotDataUrl?: string;
}

export interface RuleContext {
  url: string;
  pageType: string;
  raw: RawFetchResult;
  parsed: ParsedPage;
  robotsMeta: string;
  canonical: string;
  search: string;
  pageNo: number;
  jsonLdNodes: any[];
  products: any[];
  add: (ruleId: string, ok: boolean, evidence: string, suggestion?: string) => void;
}

export interface AuditPlugin {
  name: string;
  version?: string;
  domains?: string[];
  rules?: Record<string, RuleMeta>;
  evaluate: (ctx: RuleContext) => void;
}

export interface AuditOptions {
  useCrawlie?: boolean;
  useBrowser?: boolean;
  useVariants?: boolean;
  probeBots?: boolean;
  ua?: string;
  crawlieBin?: string;
  crawlieRawPath?: string;
  egoBrowserBin?: string;
  screenshotDir?: string;
  plugins?: AuditPlugin[];
}

export interface AuditSummary {
  url: string;
  pageType: string;
  status: number;
  hops: number;
  title: string;
  h1: number;
  metaLen: number;
  canonical: string;
  cards: number;
  jsonld: number;
  errors: number;
  warnings: number;
  conclusion: string;
}

export interface PaginationInfo {
  checked: boolean;
  pageNumbers: string[];
  page2Url?: string;
  page2Status?: number;
  page2Title?: string;
  page2MetaDescriptionLen?: number;
  page2H1Count?: number;
  page2Canonical?: string;
  page2JsonLdCount?: number;
  page2JsonLdTypes?: string[];
  page2CardCount?: number;
  page2ItemsChanged?: boolean;
  error?: string;
}

export interface VariantCheck {
  label: string;
  url: string;
  status: number;
  canonical: string;
  canonicalSame: boolean;
  titleSame: boolean;
  metaDescriptionSame: boolean;
  h1Same: boolean;
  metaRobots: string;
  metaRobotsSame: boolean;
  ogUrl: string;
  ogSame: boolean;
  jsonLdCount: number;
  jsonLdSame: boolean;
  jsonLdTracking: boolean;
  paginationChecked: boolean;
  paginationSame: boolean;
  page2VariantCanonical?: string;
  page2VariantStatus?: number;
}

export interface AuditResult {
  summary: AuditSummary;
  findings: Finding[];
  browser?: BrowserResult;
  pagination?: PaginationInfo;
  variants?: VariantCheck[];
  crawlieSummary?: unknown;
  crawlieAgent?: unknown;
  crawlieIssues?: CrawlieIssue[];
  crawlieRawPath?: string;
}

export interface CrawliePage {
  url?: string;
  finalUrl?: string;
  title?: string;
  h1?: string[];
  metaDescription?: string;
  canonical?: string;
  metaRobots?: string;
  status?: number;
  wordCount?: number;
  [key: string]: unknown;
}

export interface CrawlieIssue {
  rule?: string;
  title?: string;
  severity?: string;
  url?: string;
  detail?: string;
  [key: string]: unknown;
}
