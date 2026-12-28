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

export interface BotProbe {
  name: string;
  operator?: string;
  tier?: string;
  robots?: string;
  namedInRobots?: boolean;
  disallowedPaths?: number;
  edge?: string;
  edgeStatus?: number;
}

export interface CrawlieAgent {
  score?: number;
  probed?: boolean;
  bots?: BotProbe[];
}

export interface DiagnosisReport {
  id?: string;
  savedAt?: number;
  generatedAt: string;
  pages: DiagnosisPage[];
  crawlieRawPath?: string;
  crawlieSummary?: unknown;
  crawlieAgent?: CrawlieAgent;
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

export interface RunPayload {
  urls: string[];
  mode: "audit" | "crawl";
  probeBots?: boolean;
  userAgent?: string;
  maxPages?: number;
  maxDepth?: number;
  render?: boolean;
  checkExternal?: boolean;
}
