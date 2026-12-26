import { useEffect, useState } from "react";
import { Alert, Button, Group, Progress, Text } from "@mantine/core";
import type { UpdaterStatus } from "../updater";

export function UpdateBanner() {
  const [status, setStatus] = useState<UpdaterStatus | null>(null);

  useEffect(() => {
    const updater = window.argusUpdater;
    if (!updater) return;
    let cancelled = false;
    updater
      .getStatus()
      .then((s) => {
        if (!cancelled) setStatus(s);
      })
      .catch(() => {});
    const off = updater.onStatus((s) => {
      setStatus((prev) => {
        if (s.state === "downloading" && !s.version && prev && "version" in prev && typeof prev.version === "string") {
          return { ...s, version: prev.version };
        }
        return s;
      });
    });
    return () => {
      cancelled = true;
      off();
    };
  }, []);

  if (!status) return null;

  if (status.state === "available") {
    return (
      <Alert color="indigo" variant="light" radius="md" mb="md">
        <Text size="sm">发现新版本 v{status.version}，正在后台下载…</Text>
      </Alert>
    );
  }

  if (status.state === "downloading") {
    return (
      <Alert color="indigo" variant="light" radius="md" mb="md">
        <Text size="sm" mb={6}>
          正在下载新版本{status.version ? ` v${status.version}` : ""}（{status.percent}%）
        </Text>
        <Progress value={status.percent} size="sm" radius="xl" />
      </Alert>
    );
  }

  if (status.state === "downloaded") {
    return (
      <Alert color="green" variant="light" radius="md" mb="md">
        <Group justify="space-between" wrap="nowrap" gap="sm">
          <Text size="sm" fw={500}>
            新版本 v{status.version} 已下载完成
          </Text>
          <Button size="xs" color="green" onClick={() => window.argusUpdater?.install()}>
            {status.mode === "open-dmg" ? "打开安装包" : "立即重启更新"}
          </Button>
        </Group>
      </Alert>
    );
  }

  return null;
}
