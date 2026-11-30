import type { IncomingReply } from "./queue.ts";

export const REPLY_ENTRY_TYPE = "pi-multinotify-reply";

// 旧版本写入会话的是 pi-multinotity-reply，读取时同样认作已处理，避免重投。
const HANDLED_REPLY_ENTRY_TYPES = new Set([REPLY_ENTRY_TYPE, "pi-multinotity-reply"]);

export type ReplySessionApi = {
  sendUserMessage: (text: string, options?: { deliverAs: "followUp" }) => void;
  appendEntry: (customType: string, data: { id: string }) => void;
};

export function collectProcessedReplyIds(entries: unknown[]): Set<string> {
  const ids = new Set<string>();
  for (const value of entries) {
    const entry = value as { type?: string; customType?: string; data?: { id?: unknown } };
    if (entry.type !== "custom" || entry.customType === undefined) continue;
    if (!HANDLED_REPLY_ENTRY_TYPES.has(entry.customType)) continue;
    if (typeof entry.data?.id === "string") ids.add(entry.data.id);
  }
  return ids;
}

export function deliverReplyToSession(
  pi: ReplySessionApi,
  _ctx: { isIdle: () => boolean },
  reply: IncomingReply,
): boolean {
  try {
    pi.sendUserMessage(`[Email reply]\n${reply.body}`, { deliverAs: "followUp" });
    pi.appendEntry(REPLY_ENTRY_TYPE, { id: reply.id });
    return true;
  } catch {
    return false;
  }
}
