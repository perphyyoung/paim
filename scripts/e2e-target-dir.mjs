import path from "node:path";

const ROOT = path.join(import.meta.dirname, "..");

/// e2e 产物必须与 check/dev 的共享 target 隔离：两者 feature 集不同，
/// 同目录会互相覆盖无哈希产物并触发重编。脚本侧与 e2e/target-dir.ts 共用本函数。
export function e2eTargetDir() {
  const shared = process.env.CARGO_TARGET_DIR;
  return shared ? path.join(shared, "e2e") : path.join(ROOT, "target", "e2e");
}
