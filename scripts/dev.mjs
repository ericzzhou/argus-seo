#!/usr/bin/env node
// 一条命令同时启动后端 API（tsx serve，默认 4317）和 Vite 前端开发服务器（默认 5173）。
// 用法：npm run dev    （npm run dev:web 也指向这里）
// 如果 4317 端口已经有 API 服务在跑，会自动跳过启动后端，只起前端。

import { spawn } from "node:child_process";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const API_PORT = Number(process.env.ARGUS_PORT || 4317);

function portOpen(port) {
  return new Promise((resolve) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const done = (v) => {
      socket.destroy();
      resolve(v);
    };
    socket.setTimeout(400);
    socket.once("connect", () => done(true));
    socket.once("timeout", () => done(false));
    socket.once("error", () => done(false));
  });
}

const children = [];
let shuttingDown = false;

function shutdown(code = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  for (const c of children) {
    if (!c.killed && c.exitCode === null) {
      try {
        c.kill("SIGTERM");
      } catch {
        /* ignore */
      }
    }
  }
  process.exitCode = code;
  setTimeout(() => process.exit(code), 300).unref();
}

function launch(name, cmd, args, cwd) {
  const child = spawn(cmd, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: process.env });
  children.push(child);
  const prefix = `[${name}] `;
  const pipe = (stream, out) => {
    let buf = "";
    stream.on("data", (d) => {
      buf += String(d);
      let idx;
      while ((idx = buf.indexOf("\n")) !== -1) {
        out.write(`${prefix}${buf.slice(0, idx)}\n`);
        buf = buf.slice(idx + 1);
      }
    });
    stream.on("end", () => {
      if (buf) out.write(`${prefix}${buf}\n`);
    });
  };
  pipe(child.stdout, process.stdout);
  pipe(child.stderr, process.stderr);
  child.on("exit", (code) => {
    if (!shuttingDown) {
      console.error(`${prefix}进程退出（code ${code ?? 0}），停止其余进程`);
      shutdown(code ?? 1);
    }
  });
  return child;
}

process.on("SIGINT", () => shutdown(0));
process.on("SIGTERM", () => shutdown(0));

const tsx = path.join(root, "node_modules", ".bin", "tsx");
const vite = path.join(root, "node_modules", ".bin", "vite");

const apiAlreadyRunning = await portOpen(API_PORT);
if (apiAlreadyRunning) {
  console.log(`[dev] 检测到 127.0.0.1:${API_PORT} 已有 API 服务，跳过启动后端`);
} else {
  launch("api", tsx, ["watch", "packages/cli/src/index.ts", "serve", "--port", String(API_PORT)], root);
}
launch("web", vite, [], path.join(root, "web"));
