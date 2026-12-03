import { execFile } from "node:child_process";
import { join } from "node:path";
import type { DesktopUrgency } from "./config.ts";
import type { Notification } from "./router.ts";

const BODY_LIMIT = 400;

export type DesktopInvocation = {
  command: string;
  args: string[];
  env: Record<string, string>;
};

export type DesktopRunner = (invocation: DesktopInvocation) => Promise<void>;

async function runInvocation(invocation: DesktopInvocation): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    execFile(
      invocation.command,
      invocation.args,
      { timeout: 5000, env: { ...process.env, ...invocation.env } },
      (error) => {
        if (error) reject(error);
        else resolve();
      },
    );
  });
}

function notifySendInvocation(notification: Notification, urgency: DesktopUrgency): DesktopInvocation {
  return {
    command: "notify-send",
    args: [
      "--app-name=pi",
      `--urgency=${urgency}`,
      "--expire-time=10000",
      notification.subject,
      notification.body.slice(0, BODY_LIMIT),
    ],
    env: {},
  };
}

/**
 * Windows 10/11 toast 只能通过 WinRT 触发，而 WinRT 投影只在 Windows PowerShell 5.1
 * （powershell.exe）里可用，PowerShell 7 需要额外模块。标题和正文走环境变量，
 * 避免把用户文本拼进脚本触发转义问题。
 */
const WINDOWS_TOAST_SCRIPT = [
  "$ErrorActionPreference = 'Stop'",
  "[void][Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType=WindowsRuntime]",
  "[void][Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType=WindowsRuntime]",
  "$xml = [Windows.UI.Notifications.ToastNotificationManager]::GetTemplateContent([Windows.UI.Notifications.ToastTemplateType]::ToastText02)",
  "$text = $xml.GetElementsByTagName('text')",
  "[void]$text.Item(0).AppendChild($xml.CreateTextNode($env:PI_NOTIFY_TITLE))",
  "[void]$text.Item(1).AppendChild($xml.CreateTextNode($env:PI_NOTIFY_BODY))",
  "[void]$xml.DocumentElement.SetAttribute('duration', $env:PI_NOTIFY_DURATION)",
  "$toast = [Windows.UI.Notifications.ToastNotification]::new($xml)",
  "[Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier($env:PI_NOTIFY_APP_ID).Show($toast)",
].join("\n");

/** Windows PowerShell 自身注册的 AppID，未单独注册的 AppID 不会被系统投递通知。 */
const WINDOWS_POWERSHELL_APP_ID = "{1AC14E77-02E7-4E5D-B744-2EB1AE5198B7}\\WindowsPowerShell\\v1.0\\powershell.exe";

function windowsPowerShellPath(): string {
  const root = process.env.SystemRoot || "C:\\Windows";
  return join(root, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
}

function windowsToastInvocation(notification: Notification, urgency: DesktopUrgency): DesktopInvocation {
  return {
    command: windowsPowerShellPath(),
    args: ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_TOAST_SCRIPT],
    env: {
      PI_NOTIFY_TITLE: notification.subject,
      PI_NOTIFY_BODY: notification.body.slice(0, BODY_LIMIT),
      PI_NOTIFY_DURATION: urgency === "critical" ? "long" : "short",
      PI_NOTIFY_APP_ID: WINDOWS_POWERSHELL_APP_ID,
    },
  };
}

export function desktopInvocation(
  platform: string,
  notification: Notification,
  urgency: DesktopUrgency,
): DesktopInvocation {
  if (platform === "win32") return windowsToastInvocation(notification, urgency);
  if (platform === "linux") return notifySendInvocation(notification, urgency);
  throw new Error(`desktop notifications unsupported on ${platform}`);
}

export async function sendDesktop(
  notification: Notification,
  urgency: DesktopUrgency = "critical",
  runner: DesktopRunner = runInvocation,
  platform: NodeJS.Platform = process.platform,
): Promise<string> {
  await runner(desktopInvocation(platform, notification, urgency));
  return "desktop notification sent";
}
