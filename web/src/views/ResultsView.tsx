import { useMemo, useState } from "react";
import {
  Alert,
  Badge,
  Box,
  Button,
  Collapse,
  Group,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Table,
  Tabs,
  Text,
  TextInput,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import { IconDownload, IconHistory, IconRefresh, IconSearch } from "@tabler/icons-react";
import type { BotProbe, CrawlieAgent, DiagnosisPage, DiagnosisReport, IssueLevel } from "../types";
import { exportUrl } from "../api";
import { fmtTime, shortUrl } from "../format";

export const LEVEL_LABEL: Record<IssueLevel, string> = { error: "需修复", warn: "警告", advice: "建议" };
const LEVEL_ORDER: Record<IssueLevel, number> = { error: 0, warn: 1, advice: 2 };
const LEVEL_COLOR: Record<IssueLevel, string> = { error: "red", warn: "orange", advice: "blue" };
const LEVEL_BORDER: Record<IssueLevel, string> = {
  error: "var(--mantine-color-red-6)",
  warn: "var(--mantine-color-orange-6)",
  advice: "var(--mantine-color-blue-6)",
};
const VERDICT_COLOR: Record<string, string> = { error: "red", warn: "orange", advice: "blue", pass: "green" };
const VERDICT_SHORT: Record<string, string> = { error: "需修复", warn: "警告", advice: "建议", pass: "通过" };

interface AggIssue {
  level: IssueLevel;
  title: string;
  fix: string;
  pages: Array<{ url: string; evidence: string[] }>;
}

function aggregateIssues(pages: DiagnosisPage[]): AggIssue[] {
  const map = new Map<string, AggIssue>();
  for (const p of pages) {
    for (const it of p.issues) {
      const key = `${it.level}|${it.title}`;
      let agg = map.get(key);
      if (!agg) {
        agg = { level: it.level, title: it.title, fix: it.fix, pages: [] };
        map.set(key, agg);
      }
      agg.pages.push({ url: p.url, evidence: it.evidence });
    }
  }
  return [...map.values()].sort(
    (a, b) => LEVEL_ORDER[a.level] - LEVEL_ORDER[b.level] || b.pages.length - a.pages.length,
  );
}

type Tab = "overview" | "issues" | "pages";

export function ResultsView({
  report,
  onRestart,
  onReports,
}: {
  report: DiagnosisReport;
  onRestart: () => void;
  onReports: () => void;
}) {
  const [tab, setTab] = useState<Tab>("overview");
  const [levelFilter, setLevelFilter] = useState<IssueLevel | "all">("all");
  const [query, setQuery] = useState("");
  const [openPageUrl, setOpenPageUrl] = useState<string | null>(null);

  const pages = report.pages;
  const allIssues = useMemo(() => aggregateIssues(pages), [pages]);
  const totals = useMemo(
    () => ({
      error: pages.filter((p) => p.verdictLevel === "error").length,
      warn: pages.filter((p) => p.verdictLevel === "warn").length,
      advice: pages.filter((p) => p.verdictLevel === "advice").length,
      pass: pages.filter((p) => p.verdictLevel === "pass").length,
      issues: pages.reduce((n, p) => n + p.issues.length, 0),
      folded: pages.reduce((n, p) => n + p.mutedCount, 0),
      passedChecks: pages.reduce((n, p) => n + p.passed.length, 0),
    }),
    [pages],
  );

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allIssues
      .filter((g) => levelFilter === "all" || g.level === levelFilter)
      .filter(
        (g) =>
          !q ||
          g.title.toLowerCase().includes(q) ||
          g.fix.toLowerCase().includes(q) ||
          g.pages.some(
            (p) => p.url.toLowerCase().includes(q) || p.evidence.some((e) => e.toLowerCase().includes(q)),
          ),
      );
  }, [allIssues, levelFilter, query]);

  const openPage = (url: string) => {
    setOpenPageUrl(url);
    setTab("pages");
  };
  const page = openPageUrl ? pages.find((p) => p.url === openPageUrl) ?? null : null;

  const title = pages.length === 1 ? shortUrl(pages[0].url) : `${pages.length} 个页面`;

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" gap="md" wrap="wrap">
        <Box style={{ flex: "1 1 320px", minWidth: 0 }}>
          <Text
            component="h1"
            fw={700}
            fz={22}
            lts="-0.01em"
            truncate="end"
            title={pages.length === 1 ? pages[0].url : title}
            m={0}
          >
            {title}
          </Text>
          <Text size="xs" c="dimmed" mt={2}>
            诊断时间：{fmtTime(report.generatedAt)}
            {report.id ? ` · 报告 ${report.id}` : ""}
          </Text>
        </Box>
        <Group gap="xs" wrap="wrap">
          {report.id && (
            <>
              <Button
                component="a"
                href={exportUrl(report.id, "md")}
                variant="default"
                size="xs"
                leftSection={<IconDownload size={14} />}
              >
                MD
              </Button>
              <Button component="a" href={exportUrl(report.id, "csv")} variant="default" size="xs">
                CSV
              </Button>
              <Button component="a" href={exportUrl(report.id, "json")} variant="default" size="xs">
                JSON
              </Button>
            </>
          )}
          <Button variant="default" size="xs" leftSection={<IconRefresh size={14} />} onClick={onRestart}>
            重新检查
          </Button>
          <Button variant="default" size="xs" leftSection={<IconHistory size={14} />} onClick={onReports}>
            历史报告
          </Button>
        </Group>
      </Group>

      <Tabs value={tab} onChange={(v) => setTab((v as Tab) ?? "overview")} variant="default">
        <Tabs.List>
          <Tabs.Tab value="overview">概览</Tabs.Tab>
          <Tabs.Tab value="issues">
            <Group gap={6}>
              问题
              <Badge size="xs" variant="light" color="gray">
                {totals.issues}
              </Badge>
            </Group>
          </Tabs.Tab>
          <Tabs.Tab value="pages">
            <Group gap={6}>
              页面
              <Badge size="xs" variant="light" color="gray">
                {pages.length}
              </Badge>
            </Group>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value="overview" pt="md">
          <Stack gap="lg">
            <SimpleGrid cols={{ base: 2, sm: 3, md: 6 }} spacing="sm">
              <StatCard label="页面" value={pages.length} />
              <StatCard label="需修复" value={totals.error} color="red" />
              <StatCard label="有建议" value={totals.warn + totals.advice} color="orange" />
              <StatCard label="通过" value={totals.pass} color="green" />
              <StatCard label="已通过检查" value={totals.passedChecks} />
              <StatCard label="已折叠提示" value={totals.folded} />
            </SimpleGrid>

            {report.crawlieAgent && <AgentProbeSection agent={report.crawlieAgent} />}

            <Box>
              <Text fw={600} fz="md" mb="sm">
                需要关注（{allIssues.length} 类）
              </Text>
              {allIssues.length === 0 ? (
                <Text c="dimmed" size="sm">
                  没有发现需要处理的问题。
                </Text>
              ) : (
                <Stack gap="sm">
                  {allIssues.slice(0, 8).map((g, i) => (
                    <IssueGroupCard key={i} group={g} onOpenPage={openPage} />
                  ))}
                  {allIssues.length > 8 && (
                    <UnstyledButton onClick={() => setTab("issues")}>
                      <Text size="sm" c="indigo" fw={500}>
                        查看全部 {allIssues.length} 类问题 →
                      </Text>
                    </UnstyledButton>
                  )}
                </Stack>
              )}
            </Box>

            <Box>
              <Text fw={600} fz="md" mb="sm">
                逐页结论
              </Text>
              <Stack gap="xs">
                {pages.map((p) => (
                  <Paper
                    key={p.url}
                    withBorder
                    radius="md"
                    p="sm"
                    className="clickable-card"
                    onClick={() => openPage(p.url)}
                  >
                    <Group gap="sm" wrap="nowrap">
                      <Badge
                        color={VERDICT_COLOR[p.verdictLevel]}
                        variant="light"
                        tt="none"
                        style={{ flexShrink: 0 }}
                      >
                        {p.verdictLevel === "warn" || p.verdictLevel === "advice"
                          ? "有建议"
                          : VERDICT_SHORT[p.verdictLevel] ?? p.verdictLevel}
                      </Badge>
                      <Text size="xs" ff="monospace" truncate title={p.url} style={{ flex: 1, minWidth: 0 }}>
                        {shortUrl(p.url)}
                      </Text>
                      <Text size="xs" c="dimmed" style={{ whiteSpace: "nowrap", flexShrink: 0 }}>
                        {p.issues.length} 个问题 · 折叠 {p.mutedCount}
                      </Text>
                    </Group>
                  </Paper>
                ))}
              </Stack>
            </Box>
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="issues" pt="md">
          <Stack gap="md">
            <Group gap="sm" wrap="wrap">
              <SegmentedControl
                size="xs"
                value={levelFilter}
                onChange={(v) => setLevelFilter(v as IssueLevel | "all")}
                data={[
                  { value: "all", label: "全部" },
                  { value: "error", label: "需修复" },
                  { value: "warn", label: "警告" },
                  { value: "advice", label: "建议" },
                ]}
              />
              <TextInput
                placeholder="搜索问题、证据、URL…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                leftSection={<IconSearch size={15} />}
                size="xs"
                style={{ flex: 1, minWidth: 200 }}
              />
            </Group>
            {filtered.length === 0 ? (
              <Text c="dimmed" size="sm">
                没有匹配的问题。
              </Text>
            ) : (
              <Stack gap="sm">
                {filtered.map((g, i) => (
                  <IssueGroupCard key={i} group={g} onOpenPage={openPage} />
                ))}
              </Stack>
            )}
          </Stack>
        </Tabs.Panel>

        <Tabs.Panel value="pages" pt="md">
          <Stack gap="md">
            <Paper withBorder radius="md" style={{ overflow: "hidden" }}>
              <Table highlightOnHover verticalSpacing="sm" style={{ tableLayout: "fixed" }}>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th style={{ width: 88 }}>结论</Table.Th>
                    <Table.Th>URL</Table.Th>
                    <Table.Th style={{ width: 64 }}>状态</Table.Th>
                    <Table.Th style={{ width: "30%" }}>Title</Table.Th>
                    <Table.Th style={{ width: 56 }}>问题</Table.Th>
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {pages.map((p) => (
                    <Table.Tr
                      key={p.url}
                      onClick={() => setOpenPageUrl(p.url)}
                      style={{
                        cursor: "pointer",
                        background:
                          openPageUrl === p.url ? "var(--mantine-primary-color-light)" : undefined,
                      }}
                    >
                      <Table.Td>
                        <Badge color={VERDICT_COLOR[p.verdictLevel]} variant="light" size="sm" tt="none">
                          {VERDICT_SHORT[p.verdictLevel] ?? p.verdictLevel}
                        </Badge>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" ff="monospace" truncate title={p.url}>
                          {shortUrl(p.url)}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs">{p.status}</Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs" c="dimmed" truncate title={p.title}>
                          {p.title || "（空）"}
                        </Text>
                      </Table.Td>
                      <Table.Td>
                        <Text size="xs">{p.issues.length}</Text>
                      </Table.Td>
                    </Table.Tr>
                  ))}
                </Table.Tbody>
              </Table>
            </Paper>
            {page ? (
              <PageDetail page={page} />
            ) : (
              <Text size="sm" c="dimmed">
                点击其中一个页面查看详情。
              </Text>
            )}
          </Stack>
        </Tabs.Panel>
      </Tabs>
    </Stack>
  );
}


const ROBOTS_ZH: Record<string, string> = { allowed: "允许", partial: "部分屏蔽", blocked: "屏蔽" };
const EDGE_ZH: Record<string, string> = {
  served: "放行",
  blocked: "拦截",
  refused: "拦截",
  challenge: "拦截（挑战页）",
  timeout: "超时",
  unknown: "未知",
};

function botStatusText(b: BotProbe): string {
  const parts = [
    `robots.txt：${ROBOTS_ZH[b.robots ?? ""] ?? b.robots ?? "未知"}`,
    b.edge ? `边缘探测：${EDGE_ZH[b.edge] ?? b.edge}${b.edgeStatus ? `（HTTP ${b.edgeStatus}）` : ""}` : "边缘探测：未探测",
  ];
  return `${b.name}${b.operator ? `（${b.operator}）` : ""}\n${parts.join("\n")}`;
}

function botColor(b: BotProbe): string {
  if (b.robots === "blocked") return b.tier === "retrieval" ? "red" : "gray";
  if (b.robots === "partial") return "orange";
  if (b.edge && b.edge !== "served" && b.edge !== "unknown") return "red";
  return "green";
}

function AgentProbeSection({ agent }: { agent: CrawlieAgent }) {
  const bots = agent.bots ?? [];
  const probed = Boolean(agent.probed) || bots.some((b) => Boolean(b.edge));
  if (bots.length === 0 || !probed) return null;
  const edgeBlocked = bots.filter((b) => b.edge && b.edge !== "served" && b.edge !== "unknown");
  const retrieval = bots.filter((b) => b.tier === "retrieval");
  const training = bots.filter((b) => b.tier !== "retrieval");

  return (
    <Paper withBorder radius="md" p="lg">
      <Text fw={600} fz="md" mb="xs">
        AI 爬虫探测
      </Text>
      <Alert color={edgeBlocked.length > 0 ? "red" : "green"} variant="light" p="xs" mb="sm">
        <Text size="xs">
          {edgeBlocked.length > 0
            ? `边缘层拦截了 ${edgeBlocked.length} 个 AI 爬虫：${edgeBlocked.map((b) => b.name).join("、")}`
            : "所有探测到的 AI 爬虫请求在边缘层均被放行"}
        </Text>
      </Alert>
      {[{ label: "检索 / 引用爬虫", items: retrieval }, { label: "训练爬虫", items: training }]
        .filter((g) => g.items.length > 0)
        .map((g) => (
          <Box key={g.label} mb="xs">
            <Text size="xs" c="dimmed" mb={4}>
              {g.label}
            </Text>
            <Group gap={6}>
              {g.items.map((b) => (
                <Tooltip key={b.name} label={botStatusText(b)} multiline maw={320} withArrow>
                  <Badge color={botColor(b)} variant="light" radius="xl" size="sm" tt="none" style={{ cursor: "default" }}>
                    {b.name}
                  </Badge>
                </Tooltip>
              ))}
            </Group>
          </Box>
        ))}
      <Text size="xs" c="dimmed" mt={4}>
        徽标颜色：绿色=允许且放行，橙色=robots.txt 部分屏蔽，红色=robots.txt 屏蔽或边缘拦截。悬停查看状态码。
      </Text>
    </Paper>
  );
}

function StatCard({ label, value, color }: { label: string; value: number; color?: string }) {
  return (
    <Paper withBorder radius="md" p="md" ta="center">
      <Text fw={700} fz={24} lh={1.2} c={color}>
        {value}
      </Text>
      <Text size="xs" c="dimmed" mt={4}>
        {label}
      </Text>
    </Paper>
  );
}

function IssueGroupCard({ group, onOpenPage }: { group: AggIssue; onOpenPage: (url: string) => void }) {
  return (
    <Paper withBorder radius="md" p="md" style={{ borderLeft: `3px solid ${LEVEL_BORDER[group.level]}` }}>
      <Group gap="xs" wrap="nowrap">
        <Badge color={LEVEL_COLOR[group.level]} variant="light" size="sm" tt="none" style={{ flexShrink: 0 }}>
          {LEVEL_LABEL[group.level]}
        </Badge>
        <Text fw={600} size="sm">
          {group.title}
        </Text>
        {group.pages.length > 1 && (
          <Text size="xs" c="dimmed" ml="auto" style={{ whiteSpace: "nowrap" }}>
            {group.pages.length} 个页面
          </Text>
        )}
      </Group>
      <Group gap={8} mt={8} wrap="nowrap" align="flex-start">
        <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
          怎么改
        </Text>
        <Text size="sm">{group.fix}</Text>
      </Group>
      <Stack gap={3} mt={8}>
        {group.pages.slice(0, 6).map((pg, i) => (
          <Group key={i} gap={8} wrap="nowrap" align="baseline">
            <UnstyledButton
              onClick={() => onOpenPage(pg.url)}
              title={pg.url}
              style={{ flex: "0 1 auto", minWidth: 0, maxWidth: "50%" }}
            >
              <Text size="xs" ff="monospace" c="indigo" truncate>
                {shortUrl(pg.url)}
              </Text>
            </UnstyledButton>
            {pg.evidence.length > 0 && (
              <Text size="xs" c="dimmed" style={{ flex: 1, minWidth: 0 }} lineClamp={2}>
                {pg.evidence.join("；")}
              </Text>
            )}
          </Group>
        ))}
        {group.pages.length > 6 && (
          <Text size="xs" c="dimmed">
            另有 {group.pages.length - 6} 个页面
          </Text>
        )}
      </Stack>
    </Paper>
  );
}

function Fact({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <Box p="sm" style={{ background: "var(--mantine-color-default-hover)", borderRadius: 8, minWidth: 0 }}>
      <Text size="xs" c="dimmed" mb={2}>
        {label}
      </Text>
      <Text size="sm" ff={mono ? "monospace" : undefined} style={{ overflowWrap: "anywhere" }}>
        {value}
      </Text>
    </Box>
  );
}

function PageDetail({ page }: { page: DiagnosisPage }) {
  const [mutedOpen, setMutedOpen] = useState(false);
  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" align="flex-start" gap="sm" wrap="nowrap">
        <Text fw={600} ff="monospace" size="sm" truncate title={page.url} style={{ flex: 1, minWidth: 0 }}>
          {shortUrl(page.url)}
        </Text>
        <Badge color={VERDICT_COLOR[page.verdictLevel]} variant="light" tt="none" style={{ flexShrink: 0 }}>
          {page.verdict}
        </Badge>
      </Group>

      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm" mt="md">
        <Fact label="Title" value={page.title || "（空）"} />
        <Fact label="Meta Description" value={page.metaDescription || "（空）"} />
        <Fact label="H1" value={page.h1.length ? page.h1.join(" / ") : "（空）"} />
        <Fact label="Canonical" value={page.canonical || "（空）"} mono />
        <Fact label="meta robots" value={page.metaRobots || "（空）"} />
        <Fact label="HTTP" value={`${page.status}${page.hops ? ` · ${page.hops} 次跳转` : ""}`} />
        <Fact label="字数" value={String(page.wordCount)} />
        <Fact
          label="结构化数据"
          value={page.schemaTypes.length ? page.schemaTypes.join(", ") : "（无）"}
        />
      </SimpleGrid>

      {page.issues.length > 0 && (
        <Box mt="lg">
          <Text fw={600} size="sm" c="dimmed" mb="xs">
            需要关注（{page.issues.length}）
          </Text>
          <Stack gap="sm">
            {page.issues.map((it, i) => (
              <Paper
                key={i}
                withBorder
                radius="md"
                p="sm"
                style={{ borderLeft: `3px solid ${LEVEL_BORDER[it.level]}` }}
              >
                <Group gap="xs" wrap="nowrap">
                  <Badge
                    color={LEVEL_COLOR[it.level]}
                    variant="light"
                    size="sm"
                    tt="none"
                    style={{ flexShrink: 0 }}
                  >
                    {LEVEL_LABEL[it.level]}
                  </Badge>
                  <Text fw={600} size="sm">
                    {it.title}
                  </Text>
                </Group>
                {it.evidence.length > 0 && (
                  <Stack gap={2} mt={6} pl="xs">
                    {it.evidence.map((ev, j) => (
                      <Text key={j} size="xs" c="dimmed" style={{ overflowWrap: "anywhere" }}>
                        • {ev}
                      </Text>
                    ))}
                  </Stack>
                )}
                <Group gap={8} mt={8} wrap="nowrap" align="flex-start">
                  <Text size="sm" c="dimmed" style={{ whiteSpace: "nowrap" }}>
                    怎么改
                  </Text>
                  <Text size="sm">{it.fix}</Text>
                </Group>
              </Paper>
            ))}
          </Stack>
        </Box>
      )}

      {page.passed.length > 0 && (
        <Box mt="lg">
          <Text fw={600} size="sm" c="dimmed" mb="xs">
            已通过（{page.passed.length}）
          </Text>
          <Group gap={6}>
            {page.passed.map((c, i) => (
              <Badge key={i} color="green" variant="light" radius="xl" size="sm" tt="none">
                ✓ {c}
              </Badge>
            ))}
          </Group>
        </Box>
      )}

      {page.mutedCount > 0 && (
        <Box mt="md">
          <UnstyledButton onClick={() => setMutedOpen((v) => !v)}>
            <Text size="xs" c="dimmed">
              {mutedOpen ? "▾" : "▸"} 已折叠的低优先提示（{page.mutedCount} 条）
            </Text>
          </UnstyledButton>
          <Collapse expanded={mutedOpen}>
            <Group gap={6} mt="xs">
              {page.muted.map((m) => (
                <Badge key={m.rule} color="gray" variant="light" radius="xl" size="xs" tt="none">
                  {m.rule} ×{m.count}
                </Badge>
              ))}
            </Group>
          </Collapse>
        </Box>
      )}
    </Paper>
  );
}
