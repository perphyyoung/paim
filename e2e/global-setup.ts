/// 全局设置：整轮 e2e 前只清掉上一轮泄漏的实例目录
/// （数据目录 / 预览目录 / 改名让位留下的 `*-stale-*`）。
/// typecheck、前端构建与 e2e 二进制构建已由 package.json 的 `pnpm e2e` 显式完成，
/// 这里不再构建；每个 worker 直接 spawn 已构建好的 exe，不依赖 vite/devServer。
import fs from "node:fs";
import { join } from "node:path";
import { e2eLog } from "./e2e-logger";

/// 清理上一轮可能泄漏的实例目录。
/// 为什么必须做：目录名是 `temp/e2e-w<worker>-<序号>`，而序号每轮从 0 重新计数；
/// 上一轮若某实例的目录没删掉（进程句柄未释放 → 见 e2e-helpers 的 removeDirBestEffort），
/// 本轮同 worker 跑到相同序号就会**复用旧库**——库里已有同 md5 的图，用例会被判「重复导入」，
/// 表现为难查的偶发失败（比直接报错更贵）。`wv2-w<n>` 是按 worker 长期复用的 profile，不动。
function sweepLeakedDirs(): void {
  const temp = join(import.meta.dirname, "..", "temp");
  if (!fs.existsSync(temp)) return;
  const leaked = fs
    .readdirSync(temp)
    .filter((name) => /^(preview-)?e2e-w\d+-\d+$/.test(name) || /-stale-\d+$/.test(name));
  for (const name of leaked) {
    const dir = join(temp, name);
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
      e2eLog.warn(`[global-setup] 清理上一轮残留的实例目录 ${name}`);
    } catch (e) {
      e2eLog.warn(`[global-setup] 残留目录清理失败（本轮该序号可能复用旧数据）：${name} — ${e}`);
    }
  }
}

export default async function globalSetup() {
  e2eLog.info("[global-setup] 清理上一轮残留的实例目录");
  sweepLeakedDirs();
}
