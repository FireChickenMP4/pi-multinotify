import { execFile } from "node:child_process";
import type { DesktopUrgency } from "./config.ts";
import type { Notification } from "./router.ts";

export type DesktopRunner = (args: string[]) => Promise<void>;

async function runNotifySend(args: string[]): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile("notify-send", args, { timeout: 5000 }, (error) => {
      if (error) reject(error);
      else resolve();
    });
  });
}

export async function sendDesktop(
  notification: Notification,
  urgency: DesktopUrgency = "critical",
  runner: DesktopRunner = runNotifySend,
): Promise<string> {
  await runner([
    "--app-name=pi",
    `--urgency=${urgency}`,
    "--expire-time=10000",
    notification.subject,
    notification.body.slice(0, 400),
  ]);
  return "desktop notification sent";
}
