import { simpleParser } from "mailparser";
import type { ImapConfig } from "./config.ts";
import { initialCursor, processParsedMessage } from "./replyd-core.ts";
import { loadCursor, saveCursor } from "./replyd-state.ts";
import { routeScanLowerBound } from "./route.ts";

type ListedMessage = { uid?: number; size?: number };
type FullMessage = { source?: Buffer };

export type PollClient = {
  mailbox: { uidValidity: number | bigint; uidNext: number | bigint } | null;
  connect(): Promise<void>;
  getMailboxLock(mailbox: string): Promise<{ release(): void }>;
  fetchAll(range: string | { since: Date }, query: Record<string, unknown>, options: { uid: boolean }): Promise<ListedMessage[]>;
  fetchOne(uid: number, query: Record<string, unknown>, options: { uid: boolean }): Promise<FullMessage | false | undefined>;
};

const MAX_MESSAGES_PER_POLL = 200;

export async function pollWithClient(client: PollClient, agentDir: string, imap: ImapConfig): Promise<void> {
  await client.connect();
  const lock = await client.getMailboxLock(imap.mailbox);
  try {
    const mailbox = client.mailbox;
    if (!mailbox) throw new Error("mailbox is unavailable");
    const uidValidity = Number(mailbox.uidValidity);
    const uidNext = Number(mailbox.uidNext);
    const identity = { host: imap.host.toLowerCase(), mailbox: imap.mailbox, user: imap.user.toLowerCase() };
    const lowerBound = routeScanLowerBound(agentDir);
    let cursor = initialCursor(loadCursor(agentDir), uidValidity, uidNext, identity, lowerBound !== undefined);
    saveCursor(agentDir, cursor);
    const newestUid = Math.max(0, uidNext - 1);
    if (cursor.lastUid >= newestUid) return;

    const recovering = cursor.lastUid === 0 && lowerBound !== undefined;
    const range = recovering ? { since: lowerBound } : `${cursor.lastUid + 1}:*`;
    const messages = await client.fetchAll(range, { uid: true, size: true }, { uid: true });
    const batch = messages.slice(0, MAX_MESSAGES_PER_POLL);
    for (const message of batch) {
      if (typeof message.uid !== "number") throw new Error("IMAP response has no numeric UID");
      let status = "rejected-parse";
      const size = Number(message.size ?? 0);
      if (size <= 2 * 1024 * 1024) {
        const full = await client.fetchOne(message.uid, { source: true }, { uid: true });
        let parsed;
        if (full && full.source) {
          try {
            parsed = await simpleParser(full.source);
          } catch {
            parsed = undefined;
          }
        }
        if (parsed) {
          const result = processParsedMessage(agentDir, {
            messageId: parsed.messageId,
            inReplyTo: parsed.inReplyTo,
            references: parsed.references,
            from: (parsed.from?.value ?? []).map((entry) => entry.address ?? ""),
            subject: parsed.subject,
            text: parsed.text,
          });
          status = result.status;
        }
      } else {
        status = "rejected-size";
      }
      cursor = { ...identity, lastUid: message.uid, uidValidity };
      saveCursor(agentDir, cursor);
      console.log(`uid ${message.uid}: ${status}`);
    }
    if (batch.length === messages.length) saveCursor(agentDir, { ...identity, lastUid: newestUid, uidValidity });
  } finally {
    lock.release();
  }
}
