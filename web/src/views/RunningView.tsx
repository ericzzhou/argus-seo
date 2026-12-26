import { useEffect, useState } from "react";
import { Center, Loader, Stack, Text, Title } from "@mantine/core";

const TIPS = [
  "正在通过 crawlie 抓取原始 HTML 并跑通用规则……",
  "检查 TDK、H1、canonical、robots、结构化数据……",
  "外链会复核一次，避免把反爬误报成失效……",
  "正文 SSR 检查会用浏览器渲染一遍页面再对比……",
];

export function RunningView({ target, startedAt }: { target: string; startedAt: number }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(id);
  }, []);
  const sec = Math.max(0, Math.floor((now - startedAt) / 1000));
  const tip = TIPS[Math.floor(sec / 4) % TIPS.length];

  return (
    <Center py={100}>
      <Stack align="center" gap="sm" maw={620}>
        <Loader type="dots" size="xl" color="indigo" />
        <Title order={2} fz={24} mt="sm">
          正在检查
        </Title>
        <Text className="mono" size="sm" c="dimmed" ta="center" style={{ overflowWrap: "anywhere" }}>
          {target}
        </Text>
        <Text size="sm" c="dimmed" ta="center">
          {tip}
        </Text>
        <Text size="xs" c="dimmed" opacity={0.75}>
          已用 {sec} 秒 · 单页通常 10–40 秒，整站爬取会更久
        </Text>
      </Stack>
    </Center>
  );
}
