import { useState } from "react";
import { Box, Group, NumberInput, Paper, Stack, Switch, Text, useMantineColorScheme } from "@mantine/core";
import { getSettings, saveSettings, type ArgusSettings } from "../settings";

export function SettingsView() {
  const { colorScheme, setColorScheme } = useMantineColorScheme();
  const dark = colorScheme === "dark";
  const [settings, setSettings] = useState<ArgusSettings>(() => getSettings());

  function patch(p: Partial<ArgusSettings>) {
    const next = { ...settings, ...p };
    setSettings(next);
    saveSettings(next);
  }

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
                onChange={(v) => patch({ maxPages: Math.max(1, Math.min(200, typeof v === "number" ? v : Number(v) || 1)) })}
                styles={{ input: { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" } }}
              />
              <NumberInput
                label="整站最大点击深度"
                min={1}
                max={10}
                value={settings.maxDepth}
                onChange={(v) => patch({ maxDepth: Math.max(1, Math.min(10, typeof v === "number" ? v : Number(v) || 1)) })}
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

        <Paper withBorder radius="md" p="lg">
          <Text fw={600} mb="xs">
            关于
          </Text>
          <Text size="sm" mb={6} lh={1.65}>
            Argus 用 crawlie CLI 做采集和通用检查，再通过中文诊断层输出结论：结论 → 需要关注 → 已通过。
          </Text>
          <Text size="sm" c="dimmed" lh={1.65}>
            设置保存在当前浏览器本地；历史报告保存在本机 <code>out/reports/</code>。
          </Text>
        </Paper>
      </Stack>
    </Box>
  );
}
