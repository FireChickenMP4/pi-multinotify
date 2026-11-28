import assert from "node:assert/strict";
import test from "node:test";
import { NotificationDedup } from "../src/dedup.ts";
import { NotifyRouter, type Notification, type NotifyChannel } from "../src/router.ts";

const notice: Notification = {
  kind: "idle",
  subject: "pi done",
  body: "result",
  sessionId: "session-a",
};

test("one event fans out and duplicate events are claimed per session", async () => {
  const sent: string[] = [];
  const channel = (name: string): NotifyChannel => ({
    name,
    enabled: () => true,
    send: async () => {
      sent.push(name);
      return "sent";
    },
  });
  const router = new NotifyRouter([channel("desktop"), channel("email")], new NotificationDedup(5000));
  assert.deepEqual((await router.dispatch(notice)).map((r) => r.status), ["sent", "sent"]);
  assert.deepEqual(sent, ["desktop", "email"]);
  assert.deepEqual((await router.dispatch(notice)).map((r) => r.status), ["duplicate", "duplicate"]);
  await router.dispatch({ ...notice, sessionId: "session-b" });
  assert.deepEqual(sent, ["desktop", "email", "desktop", "email"]);
});

test("disabled and failing channels do not affect other channels", async () => {
  const sent: string[] = [];
  const router = new NotifyRouter([
    { name: "desktop", enabled: () => false, send: async () => "unexpected" },
    {
      name: "email",
      enabled: () => true,
      send: async () => {
        sent.push("email");
        throw new Error("smtp unavailable");
      },
    },
    {
      name: "other",
      enabled: () => true,
      send: async () => {
        sent.push("other");
        return "ok";
      },
    },
  ]);
  const results = await router.dispatch(notice);
  assert.deepEqual(sent, ["email", "other"]);
  assert.deepEqual(results.map((r) => r.status), ["disabled", "failed", "sent"]);
});
