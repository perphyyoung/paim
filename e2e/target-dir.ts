import path from "node:path";
import { e2eTargetDir } from "../scripts/e2e-target-dir.mjs";

export { e2eTargetDir };

export function appExePath(): string {
  return path.join(e2eTargetDir(), "debug", "paim.exe");
}
