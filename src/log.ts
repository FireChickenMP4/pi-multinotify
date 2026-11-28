import { appendFileSync, mkdirSync, renameSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { defaultAgentDir } from "./config.ts";

const MAX_LOG_BYTES = 1024 * 1024;

function appendRotating(path: string, line: string): void {
  try {
    mkdirSync(dirname(path), { recursive: true });
    try {
      if (statSync(path).size > MAX_LOG_BYTES) renameSync(path, `${path}.1`);
    } catch {
      // A missing log needs no rotation.
    }
    appendFileSync(path, `${new Date().toISOString()} ${line}\n`, "utf8");
  } catch {
    // Notification diagnostics are best effort.
  }
}

export function notifyLog(line: string, agentDir = defaultAgentDir()): void {
  appendRotating(join(agentDir, "logs", "notify.log"), line);
}

export function undeliveredLog(subject: string, body: string, agentDir = defaultAgentDir()): void {
  appendRotating(join(agentDir, "notify-email.undelivered.log"), `[${subject}] ${body.slice(0, 4000)}`);
}
