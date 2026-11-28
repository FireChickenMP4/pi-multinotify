import { mkdirSync, readdirSync, renameSync, unlinkSync, watch, type FSWatcher } from "node:fs";
import { join } from "node:path";
import { notifyLog } from "./log.ts";
import { readReplyFile, replyDirectory, type IncomingReply } from "./queue.ts";

export class ReplyConsumer {
  private readonly agentDir: string;
  private readonly sessionId: string;
  private readonly processedIds: Set<string>;
  private readonly onReply: (reply: IncomingReply) => Promise<boolean>;
  private watcher: FSWatcher | undefined;
  private scanning = false;
  private again = false;
  private closed = false;

  constructor(options: {
    agentDir: string;
    sessionId: string;
    processedIds: Set<string>;
    onReply: (reply: IncomingReply) => Promise<boolean>;
  }) {
    this.agentDir = options.agentDir;
    this.sessionId = options.sessionId;
    this.processedIds = options.processedIds;
    this.onReply = options.onReply;
  }

  start(): void {
    const dir = replyDirectory(this.agentDir, this.sessionId);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    this.watcher = watch(dir, () => {
      void this.scan().catch((cause) => notifyLog(`reply scan failed: ${String(cause)}`, this.agentDir));
    });
    this.watcher.on("error", (cause) => notifyLog(`reply watcher failed: ${cause.message}`, this.agentDir));
    void this.scan().catch((cause) => notifyLog(`reply scan failed: ${String(cause)}`, this.agentDir));
  }

  close(): void {
    this.closed = true;
    this.watcher?.close();
  }

  async scan(): Promise<void> {
    if (this.closed || this.scanning) {
      this.again = true;
      return;
    }
    this.scanning = true;
    try {
      do {
        this.again = false;
        await this.scanFiles();
      } while (this.again && !this.closed);
    } finally {
      this.scanning = false;
    }
  }

  private async scanFiles(): Promise<void> {
    const dir = replyDirectory(this.agentDir, this.sessionId);
    mkdirSync(dir, { recursive: true, mode: 0o700 });
    const replies = readdirSync(dir)
      .filter((file) => file.endsWith(".json"))
      .map((file) => {
        const path = join(dir, file);
        try {
          return { path, reply: readReplyFile(path) };
        } catch (cause) {
          renameSync(path, `${path}.invalid`);
          notifyLog(`invalid reply quarantined: ${file}: ${String(cause)}`, this.agentDir);
          return undefined;
        }
      })
      .filter((value): value is { path: string; reply: IncomingReply } => value !== undefined)
      .sort((a, b) => a.reply.receivedAt.localeCompare(b.reply.receivedAt));

    for (const { path, reply } of replies) {
      if (this.closed) return;
      if (reply.sessionId !== this.sessionId) {
        renameSync(path, `${path}.mismatch`);
        notifyLog(`mismatched reply quarantined: ${reply.id}`, this.agentDir);
        continue;
      }
      if (this.processedIds.has(reply.id)) {
        unlinkSync(path);
        continue;
      }
      let delivered = false;
      try {
        delivered = await this.onReply(reply);
      } catch {
        delivered = false;
      }
      if (delivered) unlinkSync(path);
      else {
        renameSync(path, `${path}.failed`);
        notifyLog(`failed reply quarantined: ${reply.id}`, this.agentDir);
      }
    }
  }
}
