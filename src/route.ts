import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, renameSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

export type OutboundRoute = {
  token: string;
  sessionId: string;
  messageId: string;
  createdAt: string;
  expiresAt: string;
};

export type ReplyHeaders = {
  inReplyTo?: string;
  references?: string | string[];
  subject?: string;
};

function tokenDir(agentDir: string): string {
  return join(agentDir, "notify", "routes", "tokens");
}

function messageDir(agentDir: string): string {
  return join(agentDir, "notify", "routes", "messages");
}

function normalizeMessageId(value: string): string {
  return value.trim().toLowerCase();
}

function messageKey(value: string): string {
  return createHash("sha256").update(normalizeMessageId(value)).digest("hex");
}

function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, path);
}

export function newReplyToken(): string {
  return randomBytes(18).toString("base64url");
}

export function saveRoute(options: {
  agentDir: string;
  sessionId: string;
  messageId: string;
  token?: string;
  ttlDays: number;
  now?: number;
}): OutboundRoute {
  const now = options.now ?? Date.now();
  if (!options.sessionId || options.sessionId.length > 200) throw new Error("invalid session id");
  if (!options.messageId) throw new Error("missing Message-ID");
  const token = options.token ?? newReplyToken();
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(token)) throw new Error("invalid reply token");
  const route: OutboundRoute = {
    token,
    sessionId: options.sessionId,
    messageId: options.messageId,
    createdAt: new Date(now).toISOString(),
    expiresAt: new Date(now + options.ttlDays * 86400_000).toISOString(),
  };
  writeJsonAtomic(join(tokenDir(options.agentDir), `${token}.json`), route);
  writeJsonAtomic(join(messageDir(options.agentDir), `${messageKey(options.messageId)}.json`), { token });
  return route;
}

function readValidRoute(agentDir: string, token: string, now: number): OutboundRoute | undefined {
  if (!/^[A-Za-z0-9_-]{22,64}$/.test(token)) return undefined;
  try {
    const route = JSON.parse(readFileSync(join(tokenDir(agentDir), `${token}.json`), "utf8")) as OutboundRoute;
    if (route.token !== token || typeof route.sessionId !== "string" || !route.sessionId) return undefined;
    if (Date.parse(route.expiresAt) <= now) return undefined;
    return route;
  } catch {
    return undefined;
  }
}

function referencedMessageIds(headers: ReplyHeaders): string[] {
  const references = Array.isArray(headers.references) ? headers.references : (headers.references ?? "").split(/\s+/);
  return [headers.inReplyTo ?? "", ...references].map((value) => value.trim()).filter(Boolean);
}

export function lookupRoute(agentDir: string, headers: ReplyHeaders, now = Date.now()): OutboundRoute | undefined {
  for (const messageId of referencedMessageIds(headers)) {
    try {
      const index = JSON.parse(readFileSync(join(messageDir(agentDir), `${messageKey(messageId)}.json`), "utf8")) as {
        token?: string;
      };
      if (index.token) {
        const route = readValidRoute(agentDir, index.token, now);
        if (route) return route;
      }
    } catch {
      // Try the next reference or the subject fallback.
    }
  }
  const token = /\[pi-reply:([A-Za-z0-9_-]{22,64})\]/.exec(headers.subject ?? "")?.[1];
  return token ? readValidRoute(agentDir, token, now) : undefined;
}

export function routeScanLowerBound(agentDir: string, now = Date.now()): Date | undefined {
  const dir = tokenDir(agentDir);
  if (!existsSync(dir)) return undefined;
  let earliest = Number.POSITIVE_INFINITY;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    try {
      const route = JSON.parse(readFileSync(join(dir, file), "utf8")) as OutboundRoute;
      const createdAt = Date.parse(route.createdAt);
      if (Date.parse(route.expiresAt) > now && Number.isFinite(createdAt)) earliest = Math.min(earliest, createdAt);
    } catch {
      // Another process may be replacing a route file.
    }
  }
  return Number.isFinite(earliest) ? new Date(earliest) : undefined;
}

export function pruneRoutes(agentDir: string, now = Date.now()): void {
  const dir = tokenDir(agentDir);
  if (!existsSync(dir)) return;
  for (const file of readdirSync(dir)) {
    if (!file.endsWith(".json")) continue;
    const path = join(dir, file);
    try {
      const route = JSON.parse(readFileSync(path, "utf8")) as OutboundRoute;
      if (Date.parse(route.expiresAt) > now) continue;
      unlinkSync(path);
      unlinkSync(join(messageDir(agentDir), `${messageKey(route.messageId)}.json`));
    } catch {
      // A partially written or already removed route is left for the next pass.
    }
  }
}
