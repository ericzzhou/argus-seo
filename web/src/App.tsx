import { useState } from "react";
import {
  ActionIcon,
  AppShell,
  Box,
  Container,
  Group,
  NavLink,
  Stack,
  Text,
  ThemeIcon,
  Tooltip,
  UnstyledButton,
} from "@mantine/core";
import {
  IconChevronLeft,
  IconChevronRight,
  IconHistory,
  IconSearch,
  IconSettings,
} from "@tabler/icons-react";
import type { DiagnosisReport, RunPayload } from "./types";
import { runAudit } from "./api";
import { StartView } from "./views/StartView";
import { RunningView } from "./views/RunningView";
import { ResultsView } from "./views/ResultsView";
import { ReportsView } from "./views/ReportsView";
import { SettingsView } from "./views/SettingsView";
import { UpdateBanner } from "./components/UpdateBanner";

type Phase =
  | { name: "start" }
  | { name: "running"; target: string; startedAt: number }
  | { name: "result"; report: DiagnosisReport }
  | { name: "reports" }
  | { name: "settings" }
  | { name: "error"; message: string };

export default function App() {
  const [phase, setPhase] = useState<Phase>({ name: "start" });
  const [lastPayload, setLastPayload] = useState<RunPayload | null>(null);
  const [collapsed, setCollapsed] = useState<boolean>(() => {
    try {
      return localStorage.getItem("argus-sidebar-collapsed") === "1";
    } catch {
      return false;
    }
  });

  async function start(payload: RunPayload) {
    setLastPayload(payload);
    const target =
      payload.mode === "crawl"
        ? payload.urls[0]
        : payload.urls.length > 1
          ? `${payload.urls.length} 个 URL`
          : payload.urls[0];
    setPhase({ name: "running", target, startedAt: Date.now() });
    try {
      const report = await runAudit(payload);
      setPhase({ name: "result", report });
    } catch (err) {
      setPhase({ name: "error", message: err instanceof Error ? err.message : String(err) });
    }
  }

  function toggleCollapsed() {
    setCollapsed((c) => {
      const next = !c;
      try {
        localStorage.setItem("argus-sidebar-collapsed", next ? "1" : "0");
      } catch {
        /* ignore */
      }
      return next;
    });
  }

  const inAudit =
    phase.name === "start" || phase.name === "running" || phase.name === "result" || phase.name === "error";

  return (
    <AppShell navbar={{ width: collapsed ? 64 : 220, breakpoint: "xs" }} padding={0}>
      <AppShell.Navbar p="sm">
        <UnstyledButton onClick={() => setPhase({ name: "start" })} mb="md" px="xs" py={6}>
          <Group gap={10} wrap="nowrap" justify={collapsed ? "center" : "flex-start"}>
            <ThemeIcon size={32} radius="md" variant="gradient" gradient={{ from: "indigo", to: "cyan", deg: 135 }}>
              <Text fw={800} size="sm" c="white">
                A
              </Text>
            </ThemeIcon>
            {!collapsed && (
              <Text fw={700} size="lg" lts="-0.02em">
                Argus
              </Text>
            )}
          </Group>
        </UnstyledButton>

        <Stack gap={2} style={{ flex: 1 }}>
          <NavLink
            label={collapsed ? "" : "新建检查"}
            leftSection={<IconSearch size={17} />}
            active={inAudit}
            onClick={() => setPhase({ name: "start" })}
            variant="light"
            color="indigo"
            style={{ borderRadius: 8 }}
            px={collapsed ? 0 : "xs"}
          />
          <NavLink
            label={collapsed ? "" : "历史报告"}
            leftSection={<IconHistory size={17} />}
            active={phase.name === "reports"}
            onClick={() => setPhase({ name: "reports" })}
            variant="light"
            color="indigo"
            style={{ borderRadius: 8 }}
            px={collapsed ? 0 : "xs"}
          />
        </Stack>

        <Stack gap={2}>
          <NavLink
            label={collapsed ? "" : "设置"}
            leftSection={<IconSettings size={17} />}
            active={phase.name === "settings"}
            onClick={() => setPhase({ name: "settings" })}
            variant="light"
            color="indigo"
            style={{ borderRadius: 8 }}
            px={collapsed ? 0 : "xs"}
          />
          <Group justify="center" mt={4}>
            <Tooltip label={collapsed ? "展开侧栏" : "收起侧栏"} position="right">
              <ActionIcon variant="subtle" color="gray" onClick={toggleCollapsed} aria-label="收起侧栏">
                {collapsed ? <IconChevronRight size={16} /> : <IconChevronLeft size={16} />}
              </ActionIcon>
            </Tooltip>
          </Group>
        </Stack>
      </AppShell.Navbar>

      <AppShell.Main>
        <Container size={1120} px="xl" py="xl">
          <UpdateBanner />
          {phase.name === "start" && <StartView onStart={start} initial={lastPayload} />}
          {phase.name === "running" && <RunningView target={phase.target} startedAt={phase.startedAt} />}
          {phase.name === "result" && (
            <ResultsView
              report={phase.report}
              onRestart={() => setPhase({ name: "start" })}
              onReports={() => setPhase({ name: "reports" })}
            />
          )}
          {phase.name === "reports" && (
            <ReportsView
              onOpen={(r) => setPhase({ name: "result", report: r })}
              onStart={() => setPhase({ name: "start" })}
            />
          )}
          {phase.name === "settings" && <SettingsView />}
          {phase.name === "error" && (
            <Box ta="center" py={80}>
              <Text fw={700} fz={26} mb="xs">
                检查失败
              </Text>
              <Text c="red" mb="lg" style={{ overflowWrap: "anywhere" }}>
                {phase.message}
              </Text>
              <UnstyledButton onClick={() => setPhase({ name: "start" })}>
                <Text c="indigo" fw={600}>
                  返回重试
                </Text>
              </UnstyledButton>
            </Box>
          )}
        </Container>
      </AppShell.Main>
    </AppShell>
  );
}
