import type { IncomingReply } from "./queue.ts";

export type ReplySessionApi = {
  sendUserMessage: (text: string, options?: { deliverAs: "followUp" }) => void;
  appendEntry: (customType: string, data: { id: string }) => void;
};

export function deliverReplyToSession(
  pi: ReplySessionApi,
  _ctx: { isIdle: () => boolean },
  reply: IncomingReply,
): boolean {
  try {
    pi.sendUserMessage(`[Email reply]\n${reply.body}`, { deliverAs: "followUp" });
    pi.appendEntry("pi-multinotity-reply", { id: reply.id });
    return true;
  } catch {
    return false;
  }
}
