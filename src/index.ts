import type { ExtensionAPI, ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";
import {
  defaultAgentDir,
  DESKTOP_URGENCIES,
  emailConfigPath,
  loadNotifySettings,
  setChannelEnabled,
  setDesktopUrgency,
  type DesktopUrgency,
  type NotifyChannelName,
} from "./config.ts";
import { sendDesktop } from "./desktop.ts";
import { deliverEmail } from "./email.ts";
import { notifyLog } from "./log.ts";
import { promptNotificationText } from "./prompt.ts";
import { ReplyConsumer } from "./replies.ts";
import { pruneRoutes } from "./route.ts";
import { NotifyRouter, type Notification } from "./router.ts";
import { deliverReplyToSession, REPLY_ENTRY_TYPE } from "./session-replies.ts";
import { lastAssistantText } from "./transcript.ts";

// 旧版本写入会话的是 pi-multinotity-reply，按已处理读取以免重投。
const HANDLED_REPLY_ENTRY_TYPES = new Set([REPLY_ENTRY_TYPE, "pi-multinotity-reply"]);

type NotifySessionContext = {
  sessionManager: { getSessionId(): string; getEntries(): unknown[] };
  isIdle(): boolean;
};

function sessionId(ctx: NotifySessionContext): string {
  return ctx.sessionManager.getSessionId();
}

export default function (pi: ExtensionAPI) {
  const agentDir = defaultAgentDir();
  const router = new NotifyRouter([
    {
      name: "desktop",
      enabled: () => loadNotifySettings(agentDir).desktop.enabled,
      send: (notification) => sendDesktop(notification, loadNotifySettings(agentDir).desktop.urgency),
    },
    {
      name: "email",
      enabled: () => loadNotifySettings(agentDir).email.enabled,
      send: (notification) => deliverEmail(notification, agentDir),
    },
  ]);

  async function dispatch(notification: Notification): Promise<void> {
    const results = await router.dispatch(notification);
    for (const result of results) {
      if (result.status === "failed") notifyLog(`${result.channel} failed: ${result.message}`, agentDir);
    }
  }

  let replyConsumer: ReplyConsumer | undefined;

  function stopReplies(): void {
    replyConsumer?.close();
    replyConsumer = undefined;
  }

  function startReplies(ctx: NotifySessionContext): void {
    stopReplies();
    if (!loadNotifySettings(agentDir).reply.enabled) return;
    pruneRoutes(agentDir);
    const processedIds = new Set<string>();
    for (const value of ctx.sessionManager.getEntries()) {
      const entry = value as { type?: string; customType?: string; data?: { id?: unknown } };
      if (entry.type === "custom" && entry.customType !== undefined && HANDLED_REPLY_ENTRY_TYPES.has(entry.customType) && typeof entry.data?.id === "string") {
        processedIds.add(entry.data.id);
      }
    }
    replyConsumer = new ReplyConsumer({
      agentDir,
      sessionId: sessionId(ctx),
      processedIds,
      onReply: async (reply) => {
        const delivered = deliverReplyToSession(pi, ctx, reply);
        if (delivered) processedIds.add(reply.id);
        return delivered;
      },
    });
    replyConsumer.start();
  }

  pi.registerTool({
    name: "notify_email",
    label: "Notify Email",
    description: "Send a short email to the user. Use when the user is away or asked to be notified.",
    parameters: Type.Object({
      subject: Type.String({ description: "short subject line" }),
      message: Type.String({ description: "message body" }),
    }),
    async execute(_toolCallId, params, _signal, _onUpdate, ctx) {
      const result = await deliverEmail(
        { kind: "test", subject: params.subject, body: params.message, sessionId: sessionId(ctx) },
        agentDir,
      );
      return { content: [{ type: "text", text: result }], details: {} };
    },
  });

  pi.registerTool({
    name: "email_switch",
    label: "Email Switch",
    description: "Read or change whether pi emails the user after a turn finishes or while an extension prompt is open.",
    parameters: Type.Object({
      enabled: Type.Optional(Type.Boolean()),
      status: Type.Optional(Type.Boolean()),
    }),
    async execute(_toolCallId, params) {
      if (typeof params.enabled === "boolean") setChannelEnabled("email", params.enabled, agentDir);
      const enabled = loadNotifySettings(agentDir).email.enabled;
      return { content: [{ type: "text", text: `away auto-push: ${enabled ? "ON" : "OFF"}` }], details: {} };
    },
  });

  async function channelCommand(channel: NotifyChannelName, args: string, ctx: ExtensionCommandContext): Promise<boolean> {
    if (!args.startsWith(`${channel} `)) return false;
    const action = args.slice(channel.length).trim();
    if (action !== "on" && action !== "off") {
      ctx.ui.notify(`usage: /notify ${channel} on|off`, "warning");
      return true;
    }
    setChannelEnabled(channel, action === "on", agentDir);
    if (channel === "reply") {
      if (action === "on") startReplies(ctx);
      else stopReplies();
    }
    ctx.ui.notify(`${channel} notifications: ${action.toUpperCase()}`, "info");
    return true;
  }

  pi.registerCommand("notify", {
    description: "Notifications: /notify status|desktop on|off|desktop urgency low|normal|critical|email on|off|reply on|off|test desktop|email",
    handler: async (rawArgs, ctx) => {
      const args = rawArgs.trim().toLowerCase();
      if (args.startsWith("desktop urgency ")) {
        const urgency = args.slice("desktop urgency ".length).trim();
        if (!DESKTOP_URGENCIES.includes(urgency as DesktopUrgency)) {
          ctx.ui.notify("usage: /notify desktop urgency low|normal|critical", "warning");
          return;
        }
        setDesktopUrgency(urgency as DesktopUrgency, agentDir);
        ctx.ui.notify(`desktop urgency: ${urgency}`, "info");
        return;
      }
      for (const channel of ["desktop", "email", "reply"] as const) {
        if (await channelCommand(channel, args, ctx)) return;
      }
      if (args === "test desktop" || args === "test email") {
        const notification = {
          kind: "test" as const,
          subject: "pi notification test",
          body: "The notification channel is configured correctly.",
          sessionId: sessionId(ctx),
        };
        const result = args.endsWith("desktop")
          ? await sendDesktop(notification, loadNotifySettings(agentDir).desktop.urgency)
          : await deliverEmail(notification, agentDir);
        ctx.ui.notify(result, "info");
        return;
      }
      const settings = loadNotifySettings(agentDir);
      ctx.ui.notify(
        `desktop ${settings.desktop.enabled ? "ON" : "OFF"}/${settings.desktop.urgency} | email ${settings.email.enabled ? "ON" : "OFF"} | reply ${settings.reply.enabled ? "ON" : "OFF"} | config: ${emailConfigPath(agentDir)}`,
        "info",
      );
    },
  });

  pi.registerCommand("email", {
    description: "Email notifications: /email on|off|status",
    handler: async (args, ctx) => {
      const action = args.trim().toLowerCase();
      if (action === "on" || action === "off") {
        setChannelEnabled("email", action === "on", agentDir);
        ctx.ui.notify(`away auto-push is now ${action === "on" ? "ON" : "OFF"}`, "info");
        return;
      }
      ctx.ui.notify(`away auto-push: ${loadNotifySettings(agentDir).email.enabled ? "ON" : "OFF"}`, "info");
    },
  });

  pi.on("session_start", async (_event, ctx) => {
    startReplies(ctx);
  });

  pi.on("session_shutdown", async () => {
    stopReplies();
  });

  pi.on("agent_settled", async (event, ctx) => {
    if (event.aborted || !ctx.hasUI) return;
    void dispatch({
      kind: "idle",
      subject: "pi · 完成",
      body: lastAssistantText(ctx) || "(turn finished)",
      sessionId: sessionId(ctx),
    });
  });

  pi.on("ui_prompt_start", async (event, ctx) => {
    if (!ctx.hasUI) return;
    void dispatch({
      kind: "prompt",
      subject: "pi · 等待输入",
      body: promptNotificationText(event, ctx),
      sessionId: sessionId(ctx),
    });
  });
}
