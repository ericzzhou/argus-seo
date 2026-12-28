import { useEffect, useState } from "react";
import {
  Box,
  Button,
  Group,
  NumberInput,
  Paper,
  Stack,
  Switch,
  Text,
  TextInput,
  useMantineColorScheme,
} from "@mantine/core";
import { IconRefresh } from "@tabler/icons-react";
import { getHealth } from "../api";
import { DEFAULT_USER_AGENT, getSettings, saveSettings, type ArgusSettings } from "../settings";
import type { UpdaterStatus } from "../updater";

function describeStatus(s: UpdaterStatus | null): string {
  if (!s) return "有新版本时会自动下载，并在页面顶部提示。";
  switch (s.state) {
    case "checking":
      return "正在检查更新…";
    case "not-available":
      return "已是最新版本。";
    case "available":
      return `发现新版本 v${s.version}，正在后台下载…`;
    case "downloading":
      return `正在下载新版本${s.version ? ` v${s.version}` : ""}（${s.percent}%）`;
    case "downloaded":
      return `新版本 v${s.version} 已下载，重启即可更新。`;
    case "error":
      return `检查更新失败：${s.message ?? "未知错误"}`;
    case "dev":
      return s.message ?? "开发模式不检查更新";
    default:
      return "有新版本时会自动下载，并在页面顶部提示。";
  }
}

export function SettingsView() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const dark = colorScheme === "dark";
  const [settings, setSettings] = useState<ArgusSettings>(() => getSettings());
  const [updaterStatus, setUpdaterStatus] = useState<UpdaterStatus | null>(null);
  const [appVersion, setAppVersion] = useState<string>("");

  useEffect(() => {
    const updater = typeof window !== "undefined" ? window.argusUpdater : undefined;
    if (!updater) {
      let cancelled = false;
      getHealth()
        .then((h) => {
          if (!cancelled && h.version) setAppVersion(h.version);
        })
        .catch(() => {});
      return () => {
        cancelled = true;
      };
    }
    let cancelled = false;
    updater
      .getStatus()
      .then((s) => {
        if (!cancelled) setUpdaterStatus(s);
      })
      .catch(() => {});
    updater
      .getVersion?.()
      .then((v) => {
        if (!cancelled) setAppVersion(v);
      })
      .catch(() => {});
    const off = updater.onStatus((s) => setUpdaterStatus(s));
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  function patch(p: Partial<ArgusSettings>) {
    const next = { ...settings, ...p };
    setSettings(next);
    saveSettings(next);
  }

  const updater = typeof window !== "undefined" ? window.argusUpdater : undefined;

  return (
    <Box maw={720}>
      <Text component="h1" fw={700} fz={22} lts="-0.01em" m={0} mb="md">
        设置
      </Text>

      <Stack gap="md">
        <Paper withBorder radius="md" p="lg">
          <Text fw={600} mb="xs">
            外观
          </Text>
          <Switch
            checked={dark}
            onChange={(e) => setColorScheme(e.currentTarget.checked ? "dark" : "light")}
            label="深色模式"
            description="切换浅色 / 深色主题"
          />
        </Paper>

        <Paper withBorder radius="md" p="lg">
          <Text fw={600} mb="sm">
            默认检查选项
          </Text>
          <Stack gap="sm">
            <TextInput
              label="页面检查 User-Agent"
              description={`主抓取默认 ${DEFAULT_USER_AGENT}；设置自定义 UA 后，页面抓取、失效链接复核与 JSON-LD 抓取统一使用该 UA`}
              value={settings.userAgent}
              onChange={(e) => patch({ userAgent: e.currentTarget.value })}
              placeholder={DEFAULT_USER_AGENT}
              styles={{ input: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" } }}
            />
            <Switch
              checked={settings.probeBots}
              onChange={(e) => patch({ probeBots: e.currentTarget.checked })}
              label="默认开启 AI 爬虫探测"
              description="用 GPTBot 等 UA 额外请求一次，查看是否被 WAF 拦截"
            />
            <Group grow align="flex-start">
              <NumberInput
                label="整站最大页面数"
                min={1}
                max={200}
                value={settings.maxPages}
                onChange={(v) =>
                  patch({ maxPages: Math.max(1, Math.min(200, typeof v === "number" ? v : Number(v) || 1)) })
                }
                styles={{ input: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" } }}
              />
              <NumberInput
                label="整站最大点击深度"
                min={1}
                max={10}
                value={settings.maxDepth}
                onChange={(v) =>
                  patch({ maxDepth: Math.max(1, Math.min(10, typeof v === "number" ? v : Number(v) || 1)) })
                }
                styles={{ input: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" } }}
              />
            </Group>
            <Switch
              checked={settings.render}
              onChange={(e) => patch({ render: e.currentTarget.checked })}
              label="整站爬取默认渲染 JS"
              description="用本机 headless Chrome 渲染后再检查，较慢"
            />
            <Switch
              checked={settings.checkExternal}
              onChange={(e) => patch({ checkExternal: e.currentTarget.checked })}
              label="整站爬取默认检查外链"
              description="对外链做 HEAD 检查，较慢"
            />
          </Stack>
        </Paper>

        {updater && (
          <Paper withBorder radius="md" p="lg">
            <Text fw={600} mb="xs">
              更新
            </Text>
            <Group gap="sm" align="center">
              <Button
                size="xs"
                variant="default"
                leftSection={<IconRefresh size={14} />}
                onClick={() => updater.check()}
              >
                检查更新
              </Button>
              {appVersion && (
                <Text size="xs" c="dimmed">
                  当前版本 v{appVersion}
                </Text>
              )}
            </Group>
            <Text size="sm" c="dimmed" mt="sm">
              {describeStatus(updaterStatus)}
            </Text>
            {updaterStatus?.state === "downloaded" && (
              <Button size="xs" color="green" mt="sm" onClick={() => updater.install()}>
                {updaterStatus.mode === "open-dmg" ? "打开安装包" : "立即重启更新"}
              </Button>
            )}
          </Paper>
        )}

        <Paper withBorder radius="md" p="lg">
          <Text fw={600} mb="xs">
            关于
          </Text>
          <Text size="sm" mb={6} lh={1.65}>
            Argus 用 crawlie CLI 做采集和通用检查，再通过中文诊断层输出结论：结论 → 需要关注 → 已通过。
          </Text>
          <Text size="sm" c="dimmed" lh={1.65}>
            设置保存在当前浏览器本地；历史报告保存在本机，桌面端位于应用数据目录。
          </Text>
          {appVersion && (
            <Text size="sm" c="dimmed" mt={6}>
              当前版本 v{appVersion}
            </Text>
          )}
        </Paper>
      </Stack>
    </Box>
  );
}
