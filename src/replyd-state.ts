import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import type { ReplyCursor } from "./replyd-core.ts";

function statePath(agentDir: string): string {
  return join(agentDir, "notify", "replyd-state.json");
}

export function loadCursor(agentDir: string): ReplyCursor | undefined {
  const path = statePath(agentDir);
  if (!existsSync(path)) return undefined;
  try {
    const value = JSON.parse(readFileSync(path, "utf8")) as ReplyCursor;
    if (
      !Number.isInteger(value.lastUid) ||
      !Number.isInteger(value.uidValidity) ||
      typeof value.host !== "string" ||
      typeof value.mailbox !== "string" ||
      typeof value.user !== "string"
    ) return undefined;
    return value;
  } catch {
    return undefined;
  }
}

export function saveCursor(agentDir: string, cursor: ReplyCursor): void {
  const path = statePath(agentDir);
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(cursor, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, path);
}
