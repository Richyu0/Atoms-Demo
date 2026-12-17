import type { TechStack } from "./types";

export const PRESETS: Record<string, TechStack> = {
  "node-express-sqlite": {
    preset_id: "node-express-sqlite",
    language: "node",
    framework: "express",
    serve_mode: "node_process",
    server_entry: "server/index.js",
    build_command: "npm install",
    output_dir: ".",
    sqlite_path: "data/app.db",
    proxy_mode: "reverse_proxy",
    base_path_config: "BASE_PATH 环境变量",
    package_manager: "npm",
  },
  "node-express-localstorage": {
    preset_id: "node-express-localstorage",
    language: "node",
    framework: "express",
    serve_mode: "node_process",
    server_entry: "server/index.js",
    build_command: "npm install",
    output_dir: ".",
    sqlite_path: "",
    proxy_mode: "reverse_proxy",
    base_path_config: "BASE_PATH 环境变量",
    package_manager: "npm",
  },
  "static-html": {
    preset_id: "static-html",
    language: "html",
    framework: "none",
    serve_mode: "static",
    server_entry: "",
    build_command: "",
    output_dir: ".",
    sqlite_path: "",
    proxy_mode: "static_host",
    base_path_config: "相对路径",
    package_manager: "npm",
  },
  "vite-react-static": {
    preset_id: "vite-react-static",
    language: "javascript",
    framework: "vite-react",
    serve_mode: "spa",
    server_entry: "",
    build_command: "npm install && npm run build",
    output_dir: "dist",
    sqlite_path: "",
    proxy_mode: "static_host",
    base_path_config: "Vite base 配置",
    package_manager: "npm",
  },
};

export const DEFAULT_PRESET = "node-express-sqlite";

export function listPresets(): TechStack[] {
  return Object.values(PRESETS);
}

export interface StackChoice {
  stack: TechStack;
  reason: string;
}

export function selectStack(prompt: string): StackChoice {
  const p = prompt.toLowerCase();
  if (/(纯静态|静态页面|static|原生 html|vanilla)/.test(p)) {
    return { stack: PRESETS["static-html"], reason: "命中静态页面关键词" };
  }
  if (/(vite|react|vue|spa|单页应用)/.test(p)) {
    return { stack: PRESETS["vite-react-static"], reason: "命中 SPA 关键词" };
  }
  if (/(localstorage|本地存储)/.test(p)) {
    return {
      stack: PRESETS["node-express-localstorage"],
      reason: "命中 localStorage 关键词",
    };
  }
  return { stack: PRESETS[DEFAULT_PRESET], reason: "默认技术栈" };
}
