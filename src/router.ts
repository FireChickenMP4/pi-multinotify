import { NotificationDedup } from "./dedup.ts";

export type Notification = {
  kind: "idle" | "prompt" | "test";
  subject: string;
  body: string;
  sessionId: string;
};

export type NotifyChannel = {
  name: string;
  enabled: () => boolean;
  send: (notification: Notification) => Promise<string>;
};

export type DispatchResult = {
  channel: string;
  status: "sent" | "disabled" | "failed" | "duplicate";
  message: string;
};

export class NotifyRouter {
  private readonly channels: NotifyChannel[];
  private readonly dedup: NotificationDedup;

  constructor(channels: NotifyChannel[], dedup = new NotificationDedup()) {
    this.channels = channels;
    this.dedup = dedup;
  }

  async dispatch(notification: Notification): Promise<DispatchResult[]> {
    if (!this.dedup.claim(`${notification.sessionId}:${notification.kind}`)) {
      return this.channels.map((channel) => ({ channel: channel.name, status: "duplicate", message: "suppressed" }));
    }
    return Promise.all(
      this.channels.map(async (channel): Promise<DispatchResult> => {
        try {
          if (!channel.enabled()) return { channel: channel.name, status: "disabled", message: "off" };
          const message = await channel.send(notification);
          return { channel: channel.name, status: "sent", message };
        } catch (cause) {
          return {
            channel: channel.name,
            status: "failed",
            message: cause instanceof Error ? cause.message : String(cause),
          };
        }
      }),
    );
  }
}
