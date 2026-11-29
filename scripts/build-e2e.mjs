import { execSync } from "node:child_process";
import path from "node:path";
import { e2eTargetDir } from "./e2e-target-dir.mjs";

const root = path.join(import.meta.dirname, "..");
const targetDir = e2eTargetDir();

console.log(`[build:e2e] target=${targetDir}`);
execSync("pnpm tauri build --debug --no-bundle", {
  cwd: root,
  stdio: "inherit",
  env: {
    ...process.env,
    CARGO_TARGET_DIR: targetDir,
    // auto：stderr 是 TTY 才显示进度，宽度自动探测；CI/重定向时自动隐藏
    CARGO_TERM_PROGRESS_WHEN: "auto",
  },
});
