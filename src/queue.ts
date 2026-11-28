import { existsSync, linkSync, mkdirSync, readFileSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";

export type IncomingReply = {
  id: string;
  sessionId: string;
  routeToken: string;
  messageId: string;
  from: string;
  body: string;
  receivedAt: string;
};

export function replyDirectory(agentDir: string, sessionId: string): string {
  return join(agentDir, "notify", "replies", encodeURIComponent(sessionId));
}

function validReply(value: unknown): value is IncomingReply {
  if (!value || typeof value !== "object") return false;
  const reply = value as IncomingReply;
  return (
    /^[A-Za-z0-9_-]{1,128}$/.test(reply.id) &&
    typeof reply.sessionId === "string" && reply.sessionId.length > 0 && reply.sessionId.length <= 200 &&
    typeof reply.routeToken === "string" && reply.routeToken.length > 0 && reply.routeToken.length <= 128 &&
    typeof reply.messageId === "string" && reply.messageId.length > 0 && reply.messageId.length <= 1000 &&
    typeof reply.from === "string" && reply.from.length > 0 && reply.from.length <= 320 &&
    typeof reply.body === "string" && reply.body.length > 0 && reply.body.length <= 16000 &&
    typeof reply.receivedAt === "string" && Number.isFinite(Date.parse(reply.receivedAt))
  );
}

export function queueReply(agentDir: string, reply: IncomingReply): { queued: boolean; id: string; path: string } {
  if (!validReply(reply)) throw new Error("invalid reply");
  const dir = replyDirectory(agentDir, reply.sessionId);
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `${reply.id}.json`);
  const tmp = join(dir, `.${reply.id}.${process.pid}.${Math.random().toString(16).slice(2)}.tmp`);
  const data = `${JSON.stringify(reply, null, 2)}\n`;
  try {
    writeFileSync(tmp, data, { encoding: "utf8", mode: 0o600, flag: "wx" });
    try {
      linkSync(tmp, path);
      return { queued: true, id: reply.id, path };
    } catch (cause) {
      const code = (cause as NodeJS.ErrnoException).code;
      if (code === "EEXIST") return { queued: false, id: reply.id, path };
      if (!code || !["EPERM", "ENOTSUP", "EOPNOTSUPP", "ENOSYS"].includes(code)) throw cause;
      if (existsSync(path)) return { queued: false, id: reply.id, path };
      renameSync(tmp, path);
      return { queued: true, id: reply.id, path };
    }
  } finally {
    try {
      unlinkSync(tmp);
    } catch {
      // The temporary file may already be gone after an error.
    }
  }
}

export function readReplyFile(path: string): IncomingReply {
  const value = JSON.parse(readFileSync(path, "utf8")) as unknown;
  if (!validReply(value)) throw new Error(`invalid queued reply: ${path}`);
  return value;
}
