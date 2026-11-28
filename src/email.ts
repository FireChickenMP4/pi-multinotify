import { randomUUID } from "node:crypto";
import { defaultAgentDir, loadEmailConfig, loadNotifySettings, recipients, smtpOf, type SmtpConfig } from "./config.ts";
import { notifyLog, undeliveredLog } from "./log.ts";
import type { Notification } from "./router.ts";

let renderModule: Promise<typeof import("./render.ts")> | undefined;

function loadRenderModule() {
  renderModule ??= import("./render.ts").catch((cause) => {
    renderModule = undefined;
    throw cause;
  });
  return renderModule;
}

type MailTransport = {
  sendMail: (mail: Record<string, unknown>) => Promise<{ messageId?: string }>;
  close?: () => void;
};

export async function sendMailWithTransport(
  transport: MailTransport,
  smtp: SmtpConfig,
  to: string[],
  subject: string,
  body: string,
): Promise<string | undefined> {
  const { renderMarkdown, wrapDocument } = await loadRenderModule();
  const domain = smtp.user.split("@").at(-1) || "localhost";
  const messageId = `<${randomUUID()}@${domain}>`;
  try {
    const info = await transport.sendMail({
      messageId,
      from: smtp.from ?? smtp.user,
      to: to.join(", "),
      subject,
      text: body,
      html: wrapDocument(renderMarkdown(body)),
    });
    return info.messageId ?? messageId;
  } finally {
    transport.close?.();
  }
}

async function sendOnce(subject: string, body: string, agentDir: string): Promise<string | undefined> {
  const cfg = loadEmailConfig(agentDir);
  const smtp = smtpOf(cfg);
  const to = recipients(cfg);
  if (!smtp) throw new Error("SMTP not configured (host/user/pass missing)");
  if (to.length === 0) throw new Error("no recipient configured (`to` is empty)");

  const nodemailer = await import("nodemailer");
  const transport = nodemailer.default.createTransport({
    host: smtp.host,
    port: smtp.port,
    secure: smtp.secure,
    auth: { user: smtp.user, pass: smtp.pass },
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    socketTimeout: 30_000,
  });
  return sendMailWithTransport(transport, smtp, to, subject, body);
}

const DUPLICATE_MS = 30_000;
let lastSignature = "";
let lastSignatureAt = 0;

export async function deliverEmail(notification: Notification, agentDir = defaultAgentDir()): Promise<string> {
  const signature = `${notification.subject}\n${notification.body}`;
  const now = Date.now();
  if (signature === lastSignature && now - lastSignatureAt < DUPLICATE_MS) return "duplicate suppressed";
  lastSignature = signature;
  lastSignatureAt = now;

  if (process.env.PI_NOTIFY_EMAIL_DRY === "1") {
    notifyLog(`dry-run: ${notification.subject}`, agentDir);
    return "dry-run: logged locally, not sent";
  }

  const replySettings = loadNotifySettings(agentDir).reply;
  const token = replySettings.enabled && notification.sessionId ? (await import("./route.ts")).newReplyToken() : undefined;
  const subject = token ? `${notification.subject} [pi-reply:${token}]` : notification.subject;
  let lastError = "";
  for (const delay of [0, 1000, 3000]) {
    if (delay) await new Promise((resolve) => setTimeout(resolve, delay));
    let messageId: string | undefined;
    try {
      messageId = await sendOnce(subject, notification.body, agentDir);
    } catch (cause) {
      lastError = cause instanceof Error ? cause.message : String(cause);
      continue;
    }
    let routeFailed = false;
    if (token && messageId) {
      try {
        (await import("./route.ts")).saveRoute({
          agentDir,
          sessionId: notification.sessionId,
          messageId,
          token,
          ttlDays: replySettings.routeTtlDays,
        });
      } catch (cause) {
        routeFailed = true;
        notifyLog(`sent without reply route: ${cause instanceof Error ? cause.message : String(cause)}`, agentDir);
      }
    }
    notifyLog(`sent: ${notification.subject}`, agentDir);
    return routeFailed ? "sent by email; reply routing unavailable" : "sent by email";
  }
  notifyLog(`send failed after retries: ${lastError}`, agentDir);
  undeliveredLog(subject, notification.body, agentDir);
  return `failed after retries: ${lastError}`;
}
