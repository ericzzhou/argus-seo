export type IssueLevel = "error" | "warn" | "advice";

export interface DiagnosisIssue {
  level: IssueLevel;
  title: string;
  evidence: string[];
  fix: string;
}

export interface MutedRuleCount {
  rule: string;
  count: number;
}

export interface DiagnosisPage {
  url: string;
  finalUrl: string;
  status: number;
  title: string;
  metaDescription: string;
  h1: string[];
  wordCount: number;
  schemaTypes: string[];
  canonical: string;
  metaRobots: string;
  hops: number;
  responseTimeMs: number;
  sizeBytes: number;
  indexable: boolean;
  verdict: string;
  verdictLevel: IssueLevel | "pass";
  issues: DiagnosisIssue[];
  passed: string[];
  muted: MutedRuleCount[];
  mutedCount: number;
  rawIssueCount: number;
}

export interface DiagnosisReport {
  id?: string;
  savedAt?: number;
  generatedAt: string;
  pages: DiagnosisPage[];
  crawlieRawPath?: string;
  crawlieSummary?: unknown;
  crawlieAgent?: unknown;
}

export interface CrawlieRedirectHop {
  from?: string;
  to?: string;
  status?: number;
  [key: string]: unknown;
}

export interface CrawliePage {
  url?: string;
  finalUrl?: string;
  status?: number;
  title?: string;
  metaDescription?: string;
  metaRobots?: string | null;
  canonical?: string | null;
  canonicalized?: boolean;
  h1?: string[];
  wordCount?: number;
  invalidJsonld?: number;
  schemaTypes?: string[];
  schemaValidations?: unknown[];
  redirectChain?: CrawlieRedirectHop[];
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

export interface CrawlieRaw {
  pages?: CrawliePage[];
  issues?: CrawlieIssue[];
  summary?: unknown;
  agent?: unknown;
  [key: string]: unknown;
}

export interface DiagnoseOptions {
  crawlieBin?: string;
  probeBots?: boolean;
  userAgent?: string;
  crawlieRawPath?: string;
  ssrRenderer?: (url: string) => Promise<number | null>;
}

export interface CrawlOptions {
  crawlieBin?: string;
  probeBots?: boolean;
  userAgent?: string;
  crawlieRawPath?: string;
  ssrRenderer?: (url: string) => Promise<number | null>;
  maxPages?: number;
  maxDepth?: number;
  render?: boolean;
  checkExternal?: boolean;
  respectRobots?: boolean;
  useSitemap?: boolean;
}

export interface ReportMeta {
  id: string;
  savedAt: number;
  urls: string[];
  pageCount: number;
  errorPages: number;
  warnPages: number;
  advicePages: number;
  passPages: number;
  issueCount: number;
  mutedCount: number;
}

export interface ReportDiffPage {
  url: string;
  verdictBefore: string;
  verdictAfter: string;
  verdictChanged: boolean;
  fixed: DiagnosisIssue[];
  added: DiagnosisIssue[];
  unchanged: DiagnosisIssue[];
}

export interface ReportDiff {
  from: { id: string; savedAt: number };
  to: { id: string; savedAt: number };
  pagesAdded: string[];
  pagesRemoved: string[];
  pages: ReportDiffPage[];
}
