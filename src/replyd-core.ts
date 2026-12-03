import { createHash } from "node:crypto";
import { allowedReplySenders, loadEmailConfig } from "./config.ts";
import { queueReply } from "./queue.ts";
import { lookupRoute } from "./route.ts";

export type ParsedMail = {
  messageId?: string;
  inReplyTo?: string;
  references?: string | string[];
  from: string[];
  subject?: string;
  text?: string;
};

export type MailboxIdentity = { host: string; mailbox: string; user: string };
export type ReplyCursor = MailboxIdentity & { lastUid: number; uidValidity: number };

export function senderAllowed(from: string[], allowedFrom: string[]): boolean {
  const allowed = new Set(allowedFrom.map((address) => address.trim().toLowerCase()));
  return from.some((address) => allowed.has(address.trim().toLowerCase()));
}

export function stripQuotedReply(text: string): string {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const kept: string[] = [];
  for (const line of lines) {
    const trimmed = line.trim();
    if (/^On .+ wrote:\s*$/i.test(trimmed)) break;
    if (/^在.+写道：\s*$/.test(trimmed)) break;
    if (/^-+\s*(Original Message|(回复的)?原始?邮件)\s*-+$/i.test(trimmed)) break;
    if (trimmed.startsWith(">") || (kept.some((line) => line.trim()) && /^From:\s/i.test(trimmed))) break;
    kept.push(line);
  }
  return kept.join("\n").trim().slice(0, 16000);
}

export function initialCursor(
  state: ReplyCursor | undefined,
  uidValidity: number,
  uidNext: number,
  identity: MailboxIdentity,
  hasActiveRoutes = false,
): ReplyCursor {
  const newestUid = Math.max(0, uidNext - 1);
  if (
    state?.uidValidity === uidValidity &&
    state.host === identity.host &&
    state.mailbox === identity.mailbox &&
    state.user === identity.user
  ) {
    return { ...identity, lastUid: Math.min(state.lastUid, newestUid), uidValidity };
  }
  return { ...identity, lastUid: hasActiveRoutes ? 0 : newestUid, uidValidity };
}

export function processParsedMessage(agentDir: string, mail: ParsedMail, now = Date.now()): { status: string } {
  const allowedFrom = allowedReplySenders(loadEmailConfig(agentDir));
  if (!senderAllowed(mail.from, allowedFrom)) return { status: "rejected-sender" };
  if (!mail.messageId || mail.messageId.length > 1000) return { status: "rejected-message-id" };
  if (!mail.from[0] || mail.from[0].length > 320) return { status: "rejected-sender" };
  const route = lookupRoute(agentDir, mail, now);
  if (!route) return { status: "rejected-route" };
  const body = stripQuotedReply(mail.text ?? "");
  if (!body) return { status: "rejected-empty" };
  const id = createHash("sha256").update(mail.messageId.trim().toLowerCase()).digest("hex");
  const result = queueReply(agentDir, {
    id,
    sessionId: route.sessionId,
    routeToken: route.token,
    messageId: mail.messageId,
    from: mail.from[0]!,
    body,
    receivedAt: new Date(now).toISOString(),
  });
  return { status: result.queued ? "queued" : "duplicate" };
}
