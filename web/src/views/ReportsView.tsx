import { useEffect, useState, type MouseEvent } from "react";
import {
  ActionIcon,
  Badge,
  Box,
  Button,
  Checkbox,
  Group,
  Paper,
  Stack,
  Text,
  UnstyledButton,
} from "@mantine/core";
import { IconArrowsLeftRight, IconHistory, IconTrash } from "@tabler/icons-react";
import type { DiagnosisReport, ReportDiff, ReportMeta } from "../types";
import { deleteReport, diffReports, listReports, loadReport } from "../api";
import { fmtTime, shortUrl } from "../format";

export function ReportsView({
  onOpen,
  onStart,
}: {
  onOpen: (r: DiagnosisReport) => void;
  onStart: () => void;
}) {
  const [reports, setReports] = useState<ReportMeta[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [compare, setCompare] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [diff, setDiff] = useState<ReportDiff | null>(null);
  const [diffing, setDiffing] = useState(false);

  async function refresh() {
    try {
      setReports(await listReports());
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setReports([]);
    }
  }

  useEffect(() => {
    void refresh();
  }, []);

  async function open(id: string) {
    try {
      onOpen(await loadReport(id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  async function remove(e: MouseEvent, id: string) {
    e.stopPropagation();
    try {
      await deleteReport(id);
      setSelected((s) => s.filter((x) => x !== id));
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }

  function toggleCompare() {
    setCompare((c) => !c);
    setSelected([]);
    setDiff(null);
  }

  function rowClick(id: string) {
    if (!compare) {
      void open(id);
      return;
    }
    setDiff(null);
    setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id].slice(-2)));
  }

  async function runDiff() {
    if (!reports || selected.length !== 2) return;
    const pair = reports.filter((r) => selected.includes(r.id)).sort((a, b) => a.savedAt - b.savedAt);
    setDiffing(true);
    try {
      setDiff(await diffReports(pair[0].id, pair[1].id));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setDiffing(false);
    }
  }

  const canDiff = selected.length === 2;

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start" gap="md" wrap="wrap">
        <Box>
          <Text component="h1" fw={700} fz={22} lts="-0.01em" m={0}>
            历史报告
          </Text>
          <Text size="xs" c="dimmed" mt={2}>
            每次诊断会自动保存在本机，方便回看和前后对比
          </Text>
        </Box>
        <Group gap="xs">
          {reports && reports.length >= 2 && (
            <Button
              variant={compare ? "filled" : "default"}
              size="xs"
              leftSection={<IconArrowsLeftRight size={14} />}
              onClick={toggleCompare}
            >
              {compare ? "取消对比" : "对比"}
            </Button>
          )}
          <Button variant="default" size="xs" onClick={onStart}>
            新建检查
          </Button>
        </Group>
      </Group>

      {error && (
        <Text c="red" size="sm">
          {error}
        </Text>
      )}

      {compare && (
        <Paper withBorder radius="md" p="sm">
          <Group justify="space-between" gap="sm" wrap="wrap">
            <Text size="sm" c="dimmed">
              {canDiff
                ? "已选择两份报告，按时间顺序对比（旧 → 新）。"
                : `选择两份报告进行对比（${selected.length}/2）`}
            </Text>
            <Button size="xs" disabled={!canDiff || diffing} onClick={runDiff}>
              {diffing ? "对比中…" : "开始对比"}
            </Button>
          </Group>
        </Paper>
      )}

      {diff && <DiffPanel diff={diff} onClose={() => setDiff(null)} />}

      {reports === null ? (
        <Text c="dimmed" size="sm">
          加载中…
        </Text>
      ) : reports.length === 0 ? (
        <Paper withBorder radius="md" p="xl" ta="center">
          <Stack align="center" gap="xs">
            <IconHistory size={28} color="var(--mantine-color-dimmed)" />
            <Text fw={600}>还没有历史报告</Text>
            <Text size="sm" c="dimmed">
              检查一个页面后会自动保存，之后就能在这里回看或对比。
            </Text>
          </Stack>
        </Paper>
      ) : (
        <Stack gap="xs">
          {reports.map((r) => {
            const sel = selected.includes(r.id);
            const first = r.urls[0] ? shortUrl(r.urls[0]) : "未知 URL";
            return (
              <Paper
                key={r.id}
                withBorder
                radius="md"
                p="sm"
                className="clickable-card"
                onClick={() => rowClick(r.id)}
                style={{
                  background: sel ? "var(--mantine-primary-color-light)" : undefined,
                }}
              >
                <Group gap="sm" wrap="nowrap">
                  {compare && (
                    <Checkbox
                      checked={sel}
                      readOnly
                      onClick={(e) => e.stopPropagation()}
                      aria-label="选择报告"
                      style={{ flexShrink: 0 }}
                    />
                  )}
                  <Box style={{ flex: 1, minWidth: 0 }}>
                    <Text size="sm" ff="monospace" truncate title={r.urls[0]}>
                      {first}
                    </Text>
                    <Text size="xs" c="dimmed" mt={2}>
                      {fmtTime(r.savedAt)}
                      {r.urls.length > 1 ? ` · ${r.urls.length} 个 URL` : ""} · {r.pageCount} 个页面 · {r.issueCount} 个问题
                    </Text>
                  </Box>
                  <Group gap={6} wrap="nowrap" style={{ flexShrink: 0 }}>
                    {r.errorPages > 0 && (
                      <Badge color="red" variant="light" size="sm" tt="none">
                        {r.errorPages} 需修复
                      </Badge>
                    )}
                    {r.warnPages + r.advicePages > 0 && (
                      <Badge color="orange" variant="light" size="sm" tt="none">
                        {r.warnPages + r.advicePages} 有建议
                      </Badge>
                    )}
                    {r.passPages > 0 && (
                      <Badge color="green" variant="light" size="sm" tt="none">
                        {r.passPages} 通过
                      </Badge>
                    )}
                  </Group>
                  {!compare && (
                    <ActionIcon
                      variant="subtle"
                      color="gray"
                      title="删除"
                      aria-label="删除"
                      onClick={(e) => remove(e, r.id)}
                      style={{ flexShrink: 0 }}
                    >
                      <IconTrash size={15} />
                    </ActionIcon>
                  )}
                </Group>
              </Paper>
            );
          })}
        </Stack>
      )}
    </Stack>
  );
}

function DiffPanel({ diff, onClose }: { diff: ReportDiff; onClose: () => void }) {
  return (
    <Paper withBorder radius="md" p="lg">
      <Group justify="space-between" mb="sm">
        <Text fw={600} fz="md">
          对比结果
        </Text>
        <Button variant="subtle" color="gray" size="xs" onClick={onClose}>
          关闭
        </Button>
      </Group>
      {diff.pagesAdded.length > 0 && (
        <Text size="sm" mb={4}>
          新增页面：{diff.pagesAdded.map(shortUrl).join("、")}
        </Text>
      )}
      {diff.pagesRemoved.length > 0 && (
        <Text size="sm" mb={4}>
          移除页面：{diff.pagesRemoved.map(shortUrl).join("、")}
        </Text>
      )}
      {diff.pages.map((p) => (
        <Box key={p.url} pt="md" mt="md" style={{ borderTop: "1px solid var(--mantine-color-default-border)" }}>
          <Group justify="space-between" gap="sm" wrap="wrap" mb="xs">
            <Text size="xs" ff="monospace" truncate title={p.url} style={{ maxWidth: "60%" }}>
              {shortUrl(p.url)}
            </Text>
            <Text size="xs" c={p.verdictChanged ? "orange" : "dimmed"} fw={p.verdictChanged ? 600 : 400}>
              {p.verdictBefore} → {p.verdictAfter}
            </Text>
          </Group>

          {p.fixed.length > 0 && (
            <Group gap="xs" mb="xs" align="baseline">
              <Text size="xs" c="green" fw={600} style={{ minWidth: 44 }}>
                已修复
              </Text>
              <Group gap={6}>
                {p.fixed.map((i, idx) => (
                  <Badge key={idx} color="green" variant="light" size="sm" tt="none">
                    ✓ {i.title}
                  </Badge>
                ))}
              </Group>
            </Group>
          )}

          {p.added.length > 0 && (
            <Group gap="xs" mb="xs" align="baseline">
              <Text size="xs" c="red" fw={600} style={{ minWidth: 44 }}>
                新增
              </Text>
              <Group gap={6}>
                {p.added.map((i, idx) => (
                  <Badge key={idx} color={i.level === "error" ? "red" : "orange"} variant="light" size="sm" tt="none">
                    ! {i.title}
                  </Badge>
                ))}
              </Group>
            </Group>
          )}

          <Group gap="xs" align="baseline">
            <Text size="xs" c="dimmed" fw={600} style={{ minWidth: 44 }}>
              未变
            </Text>
            <Text size="xs" c="dimmed">
              {p.unchanged.length} 项
            </Text>
          </Group>
        </Box>
      ))}
    </Paper>
  );
}
