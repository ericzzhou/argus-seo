import { useState, type FormEvent } from "react";
import {
  Alert,
  Badge,
  Box,
  Button,
  Collapse,
  Group,
  NumberInput,
  Paper,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Textarea,
  TextInput,
  Title,
  UnstyledButton,
} from "@mantine/core";
import { IconAdjustmentsHorizontal, IconArrowRight, IconChevronDown } from "@tabler/icons-react";
import type { RunPayload } from "../types";
import { DEFAULT_USER_AGENT, getSettings } from "../settings";

type Mode = "page" | "list" | "crawl";

const MODES: Array<{ id: Mode; label: string; hint: string; placeholder: string }> = [
  { id: "page", label: "单页", hint: "诊断一个页面", placeholder: "https://www.yami.com/us/en/collections/k-beauty" },
  {
    id: "list",
    label: "URL 列表",
    hint: "批量诊断，一行一个；可以贴带 utm / track / sort 的变种 URL",
    placeholder: "https://www.yami.com/us/en/p/...\nhttps://www.yami.com/us/en/p/...?utm_source=google&utm_medium=cpc",
  },
  { id: "crawl", label: "整站爬取", hint: "从一个入口 URL 爬取站内页面并诊断", placeholder: "https://www.yami.com/us/en/collections/k-beauty" },
];

const MONO_INPUT = { fontFamily: "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace" };

export function StartView({ onStart, initial }: { onStart: (p: RunPayload) => void; initial?: RunPayload | null }) {
  const settings = getSettings();
  const [mode, setMode] = useState<Mode>(
    initial?.mode === "crawl" ? "crawl" : initial && initial.urls.length > 1 ? "list" : "page",
  );
  const [url, setUrl] = useState(initial?.urls[0] ?? "");
  const [list, setList] = useState(initial && initial.urls.length > 1 ? initial.urls.join("\n") : "");
  const [probeBots, setProbeBots] = useState(initial?.probeBots ?? settings.probeBots);
  const [userAgent, setUserAgent] = useState(initial?.userAgent ?? settings.userAgent ?? DEFAULT_USER_AGENT);
  const [maxPages, setMaxPages] = useState(initial?.maxPages ?? settings.maxPages);
  const [maxDepth, setMaxDepth] = useState(initial?.maxDepth ?? settings.maxDepth);
  const [render, setRender] = useState(initial?.render ?? settings.render);
  const [checkExternal, setCheckExternal] = useState(initial?.checkExternal ?? settings.checkExternal);
  const [advanced, setAdvanced] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const active = MODES.find((m) => m.id === mode)!;

  const normalize = (u: string) => {
    const t = u.trim();
    if (!t) return "";
    return /^https?:\/\//i.test(t) ? t : `https://${t}`;
  };

  function submit(e: FormEvent) {
    e.preventDefault();
    if (mode === "list") {
      const urls = list.split(/\r?\n/).map(normalize).filter(Boolean);
      if (urls.length === 0) {
        setError("请至少输入一个 URL");
        return;
      }
      setError(null);
      onStart({ urls: [...new Set(urls)], mode: "audit", probeBots, userAgent });
      return;
    }
    const u = normalize(url);
    if (!u) {
      setError("请输入 URL");
      return;
    }
    setError(null);
    if (mode === "crawl") {
      onStart({ urls: [u], mode: "crawl", probeBots, userAgent, maxPages, maxDepth, render, checkExternal });
    } else {
      onStart({ urls: [u], mode: "audit", probeBots, userAgent });
    }
  }

  return (
    <Box maw={760} mx="auto" mt="xl">
      <Stack align="center" gap={10} mb="xl" ta="center">
        <Badge variant="light" color="indigo" radius="xl" size="md" tt="none">
          通用 SEO 诊断
        </Badge>
        <Title order={1} fz={34} lts="-0.02em">
          输入 URL，拿到结论。
        </Title>
        <Text c="dimmed" maw={560} lh={1.65}>
          粘贴页面 URL，检查抓取与索引、结构化数据、正文渲染、canonical 等常见 SEO 问题，按严重程度给出中文修复建议；已通过项也会记录，方便复查。
        </Text>
      </Stack>

      <Paper withBorder shadow="sm" radius="lg" p="xl">
        <form onSubmit={submit}>
          <Group justify="center" mb="xs">
            <SegmentedControl
              value={mode}
              onChange={(v) => setMode(v as Mode)}
              data={MODES.map((m) => ({ value: m.id, label: m.label }))}
            />
          </Group>
          <Text size="xs" c="dimmed" ta="center" mb="md">
            {active.hint}
          </Text>

          {mode === "list" ? (
            <Textarea
              placeholder={active.placeholder}
              value={list}
              onChange={(e) => setList(e.target.value)}
              rows={5}
              styles={{ input: MONO_INPUT }}
              radius="md"
            />
          ) : (
            <Group gap="sm" wrap="nowrap" align="stretch">
              <TextInput
                aria-label="页面 URL"
                placeholder={active.placeholder}
                value={url}
                autoFocus
                onChange={(e) => setUrl(e.target.value)}
                styles={{ input: { ...MONO_INPUT, height: 44 } }}
                style={{ flex: 1 }}
                radius="md"
              />
              <Button type="submit" size="md" h={44} rightSection={<IconArrowRight size={16} />} radius="md">
                {mode === "crawl" ? "开始爬取" : "开始诊断"}
              </Button>
            </Group>
          )}

          <Box mt="md">
            <UnstyledButton onClick={() => setAdvanced((v) => !v)}>
              <Group gap={5}>
                <IconAdjustmentsHorizontal size={15} />
                <Text size="xs" c="dimmed">
                  高级选项
                </Text>
                <IconChevronDown
                  size={14}
                  style={{ transform: advanced ? "rotate(180deg)" : undefined, transition: "transform 150ms ease" }}
                />
              </Group>
            </UnstyledButton>

            <Collapse expanded={advanced}>
              <Stack gap="sm" mt="sm">
                <TextInput
                  label="User-Agent"
                  description={`页面检查使用的 UA；默认 ${DEFAULT_USER_AGENT}`}
                  value={userAgent}
                  onChange={(e) => setUserAgent(e.currentTarget.value)}
                  placeholder={DEFAULT_USER_AGENT}
                  styles={{ input: MONO_INPUT }}
                />
                <Switch
                  checked={probeBots}
                  onChange={(e) => setProbeBots(e.currentTarget.checked)}
                  label="AI 爬虫探测"
                  description="用 GPTBot 等 UA 额外请求一次，查看是否被 WAF 拦截"
                />
                {mode === "crawl" && (
                  <>
                    <Group grow align="flex-start">
                      <NumberInput
                        label="最大页面数"
                        min={1}
                        max={200}
                        value={maxPages}
                        onChange={(v) => setMaxPages(Math.max(1, Math.min(200, typeof v === "number" ? v : Number(v) || 1)))}
                        styles={{ input: MONO_INPUT }}
                      />
                      <NumberInput
                        label="最大点击深度"
                        min={1}
                        max={10}
                        value={maxDepth}
                        onChange={(v) => setMaxDepth(Math.max(1, Math.min(10, typeof v === "number" ? v : Number(v) || 1)))}
                        styles={{ input: MONO_INPUT }}
                      />
                    </Group>
                    <Switch
                      checked={render}
                      onChange={(e) => setRender(e.currentTarget.checked)}
                      label="渲染 JS"
                      description="用本机 headless Chrome 渲染后再检查，较慢"
                    />
                    <Switch
                      checked={checkExternal}
                      onChange={(e) => setCheckExternal(e.currentTarget.checked)}
                      label="检查外链"
                      description="对外链做 HEAD 检查，较慢"
                    />
                  </>
                )}
              </Stack>
            </Collapse>
          </Box>

          {mode === "list" && (
            <Button
              type="submit"
              size="md"
              fullWidth
              mt="lg"
              rightSection={<IconArrowRight size={16} />}
              radius="md"
            >
              开始诊断
            </Button>
          )}

          {error && (
            <Alert color="red" mt="md" variant="light" py="xs">
              {error}
            </Alert>
          )}
        </form>
      </Paper>
    </Box>
  );
}
