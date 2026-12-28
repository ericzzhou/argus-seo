import { useState, type ReactNode } from "react";
import {
  ActionIcon,
  AppShell,
  Box,
  Container,
  Group,
  NavLink,
  Stack,
  Text,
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

function CollapsedNavItem({
  label,
  active,
  onClick,
  children,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <Group justify="center">
      <Tooltip label={label} position="right">
        <ActionIcon
          variant={active ? "light" : "subtle"}
          color="indigo"
          size="lg"
          onClick={onClick}
          aria-label={label}
        >
          {children}
        </ActionIcon>
      </Tooltip>
    </Group>
  );
}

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

  function recheck(report: DiagnosisReport) {
    const urls = report.pages.map((p) => p.url).filter(Boolean);
    if (urls.length > 0) {
      setLastPayload({
        urls,
        mode: "audit",
        probeBots: lastPayload?.probeBots,
        userAgent: lastPayload?.userAgent,
      });
    }
    setPhase({ name: "start" });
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
      <AppShell.Navbar p={collapsed ? "xs" : "sm"}>
        <UnstyledButton
          onClick={() => setPhase({ name: "start" })}
          mb="md"
          px={collapsed ? 0 : "xs"}
          py={6}
          w="100%"
        >
          <Group gap={10} wrap="nowrap" justify={collapsed ? "center" : "flex-start"}>
            <img src="/logo.svg" alt="Argus" width={32} height={32} style={{ display: "block", flexShrink: 0 }} />
            {!collapsed && (
              <Text fw={700} size="lg" lts="-0.02em">
                Argus
              </Text>
            )}
          </Group>
        </UnstyledButton>

        <Stack gap={2} style={{ flex: 1 }}>
          {collapsed ? (
            <>
              <CollapsedNavItem label="新建检查" active={inAudit} onClick={() => setPhase({ name: "start" })}>
                <IconSearch size={17} />
              </CollapsedNavItem>
              <CollapsedNavItem
                label="历史报告"
                active={phase.name === "reports"}
                onClick={() => setPhase({ name: "reports" })}
              >
                <IconHistory size={17} />
              </CollapsedNavItem>
            </>
          ) : (
            <>
              <NavLink
                label="新建检查"
                leftSection={<IconSearch size={17} />}
                active={inAudit}
                onClick={() => setPhase({ name: "start" })}
                variant="light"
                color="indigo"
                style={{ borderRadius: 8 }}
                px="xs"
              />
              <NavLink
                label="历史报告"
                leftSection={<IconHistory size={17} />}
                active={phase.name === "reports"}
                onClick={() => setPhase({ name: "reports" })}
                variant="light"
                color="indigo"
                style={{ borderRadius: 8 }}
                px="xs"
              />
            </>
          )}
        </Stack>

        <Stack gap={2}>
          {collapsed ? (
            <CollapsedNavItem
              label="设置"
              active={phase.name === "settings"}
              onClick={() => setPhase({ name: "settings" })}
            >
              <IconSettings size={17} />
            </CollapsedNavItem>
          ) : (
            <NavLink
              label="设置"
              leftSection={<IconSettings size={17} />}
              active={phase.name === "settings"}
              onClick={() => setPhase({ name: "settings" })}
              variant="light"
              color="indigo"
              style={{ borderRadius: 8 }}
              px="xs"
            />
          )}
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
              onRestart={() => recheck(phase.report)}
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
