// 构建桌面客户端前置步骤：
// 1. 构建 Web 前端（web/dist）
// 2. 用 esbuild 把 Electron main + 本地 API 服务打成 desktop/dist/main.cjs
// 3. 复制 preload.cjs 到 desktop/dist/
// 4. 把当前平台的 crawlie 原生二进制复制到 desktop/vendor/，供 electron-builder 打包进 resources/bin

import { build } from "esbuild";
import { chmodSync, copyFileSync, mkdirSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const desktopDir = path.join(root, "desktop");
const distDir = path.join(desktopDir, "dist");
mkdirSync(distDir, { recursive: true });

const viteBin = path.join(root, "node_modules", "vite", "bin", "vite.js");
execFileSync(process.execPath, [viteBin, "build"], { cwd: path.join(root, "web"), stdio: "inherit" });

await build({
  entryPoints: [path.join(desktopDir, "main.ts")],
  outfile: path.join(distDir, "main.cjs"),
  bundle: true,
  platform: "node",
  format: "cjs",
  target: "node20",
  external: ["electron"],
  logLevel: "warning",
});

copyFileSync(path.join(desktopDir, "preload.cjs"), path.join(distDir, "preload.cjs"));

const vendorDir = path.join(desktopDir, "vendor");
mkdirSync(vendorDir, { recursive: true });
const crawlieBin = require("crawlie/resolve.js").binaryPath("crawlie");
const binName = process.platform === "win32" ? "crawlie.exe" : "crawlie";
const dest = path.join(vendorDir, binName);
copyFileSync(crawlieBin, dest);
if (process.platform !== "win32") chmodSync(dest, 0o755);
console.log(`[desktop] main.cjs + preload.cjs -> ${distDir}`);
console.log(`[desktop] crawlie binary -> ${dest}`);
