import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";

export type SmtpConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from?: string;
};

export type ImapConfig = {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  mailbox: string;
};

export type EmailConfig = {
  smtp?: Partial<SmtpConfig>;
  imap?: Partial<ImapConfig>;
  to?: string | string[];
  reply?: { allowedFrom?: string[] };
};

export type NotifyChannelName = "desktop" | "email" | "reply";
export const DESKTOP_URGENCIES = ["low", "normal", "critical"] as const;
export type DesktopUrgency = (typeof DESKTOP_URGENCIES)[number];

export type NotifySettings = {
  desktop: { enabled: boolean; urgency: DesktopUrgency };
  email: { enabled: boolean };
  reply: { enabled: boolean; pollIntervalSeconds: number; routeTtlDays: number };
};

export function defaultAgentDir(): string {
  return process.env.PI_CODING_AGENT_DIR?.trim() || join(homedir(), ".pi", "agent");
}

export function emailConfigPath(agentDir = defaultAgentDir()): string {
  return process.env.PI_NOTIFY_EMAIL_CONFIG?.trim() || join(agentDir, "notify-email.json");
}

export function notifyStatePath(agentDir = defaultAgentDir()): string {
  return join(agentDir, "notify.json");
}

function readJson(path: string): Record<string, unknown> {
  if (!existsSync(path)) return {};
  return JSON.parse(readFileSync(path, "utf8")) as Record<string, unknown>;
}

function writeJsonAtomic(path: string, value: unknown): void {
  mkdirSync(dirname(path), { recursive: true });
  const tmp = `${path}.${process.pid}.tmp`;
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, { encoding: "utf8", mode: 0o600 });
  renameSync(tmp, path);
}

export function loadEmailConfig(agentDir = defaultAgentDir()): EmailConfig {
  const path = emailConfigPath(agentDir);
  if (!existsSync(path)) return {};
  try {
    return JSON.parse(readFileSync(path, "utf8")) as EmailConfig;
  } catch (cause) {
    throw new Error(`invalid config at ${path}: ${cause instanceof Error ? cause.message : cause}`);
  }
}

export function smtpOf(cfg: EmailConfig): SmtpConfig | null {
  const s = cfg.smtp;
  if (!s?.host || !s.user || !s.pass) return null;
  return {
    host: s.host,
    port: typeof s.port === "number" ? s.port : 465,
    secure: typeof s.secure === "boolean" ? s.secure : true,
    user: s.user,
    pass: s.pass,
    ...(s.from ? { from: s.from } : {}),
  };
}

export function imapOf(cfg: EmailConfig): ImapConfig | null {
  const i = cfg.imap;
  const smtp = smtpOf(cfg);
  const user = i?.user ?? smtp?.user;
  const pass = i?.pass ?? smtp?.pass;
  if (!i?.host || !user || !pass) return null;
  return {
    host: i.host,
    port: typeof i.port === "number" ? i.port : 993,
    secure: typeof i.secure === "boolean" ? i.secure : true,
    user,
    pass,
    mailbox: i.mailbox || "INBOX",
  };
}

export function recipients(cfg: EmailConfig): string[] {
  const to = cfg.to;
  if (!to) return [];
  return (Array.isArray(to) ? to : [to]).map((x) => String(x).trim()).filter(Boolean);
}

export function allowedReplySenders(cfg: EmailConfig): string[] {
  return (cfg.reply?.allowedFrom ?? []).map((x) => x.trim().toLowerCase()).filter(Boolean);
}

function boundedNumber(value: unknown, fallback: number, min: number, max: number): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.floor(value))) : fallback;
}

function desktopUrgency(value: unknown): DesktopUrgency {
  return value === "low" || value === "normal" || value === "critical" ? value : "critical";
}

export function loadNotifySettings(agentDir = defaultAgentDir()): NotifySettings {
  let raw: {
    desktop?: { enabled?: boolean; urgency?: DesktopUrgency };
    email?: { enabled?: boolean };
    reply?: { enabled?: boolean; pollIntervalSeconds?: number; routeTtlDays?: number };
  };
  try {
    raw = readJson(notifyStatePath(agentDir));
  } catch {
    raw = {};
  }
  let legacyEmail = false;
  try {
    legacyEmail = (readJson(join(agentDir, "email-switch.json")) as { enabled?: boolean }).enabled === true;
  } catch {
    legacyEmail = false;
  }
  return {
    desktop: {
      enabled: raw.desktop?.enabled ?? true,
      urgency: desktopUrgency(raw.desktop?.urgency),
    },
    email: { enabled: raw.email?.enabled ?? legacyEmail },
    reply: {
      enabled: raw.reply?.enabled ?? false,
      pollIntervalSeconds: boundedNumber(raw.reply?.pollIntervalSeconds, 45, 15, 3600),
      routeTtlDays: boundedNumber(raw.reply?.routeTtlDays, 30, 1, 365),
    },
  };
}

export function setChannelEnabled(channel: NotifyChannelName, enabled: boolean, agentDir = defaultAgentDir()): void {
  const path = notifyStatePath(agentDir);
  const raw = readJson(path);
  const previous = (raw[channel] ?? {}) as Record<string, unknown>;
  raw[channel] = { ...previous, enabled };
  writeJsonAtomic(path, raw);
  if (channel === "email") writeJsonAtomic(join(agentDir, "email-switch.json"), { enabled });
}

export function setDesktopUrgency(urgency: DesktopUrgency, agentDir = defaultAgentDir()): void {
  if (!DESKTOP_URGENCIES.includes(urgency)) throw new Error("invalid desktop urgency");
  const path = notifyStatePath(agentDir);
  const raw = readJson(path);
  const desktop = (raw.desktop ?? {}) as Record<string, unknown>;
  raw.desktop = { ...desktop, urgency };
  writeJsonAtomic(path, raw);
}
