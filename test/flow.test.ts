import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { processParsedMessage } from "../src/replyd-core.ts";
import { ReplyConsumer } from "../src/replies.ts";
import { saveRoute } from "../src/route.ts";
import { deliverReplyToSession } from "../src/session-replies.ts";

test("valid email reaches only its session once; spoofed mail is ignored", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotity-flow-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(
    join(dir, "notify-email.json"),
    JSON.stringify({ reply: { allowedFrom: ["user@example.com"] } }),
  );
  const route = saveRoute({
    agentDir: dir,
    sessionId: "session-a",
    messageId: "<notice@example.com>",
    ttlDays: 7,
  });
  const mail = {
    messageId: "<reply@example.com>",
    inReplyTo: "<notice@example.com>",
    from: ["USER@example.com"],
    subject: `Re: pi [pi-reply:${route.token}]`,
    text: "Please continue",
  };
  assert.equal(processParsedMessage(dir, mail).status, "queued");
  assert.equal(
    processParsedMessage(dir, { ...mail, messageId: "<spoof@example.com>", from: ["attacker@example.net"] }).status,
    "rejected-sender",
  );

  const received: string[] = [];
  const processedIds = new Set<string>();
  const consumer = new ReplyConsumer({
    agentDir: dir,
    sessionId: "session-a",
    processedIds,
    onReply: async (reply) => {
      received.push(reply.body);
      processedIds.add(reply.id);
    },
  });
  await consumer.scan();
  await consumer.scan();
  consumer.close();
  assert.deepEqual(received, ["Please continue"]);
});

test("session injection uses followUp while busy and persists the reply ID", () => {
  const calls: Array<{ text: string; options?: unknown }> = [];
  const entries: string[] = [];
  const pi = {
    sendUserMessage: (text: string, options?: unknown) => calls.push({ text, options }),
    appendEntry: (_type: string, data: { id: string }) => entries.push(data.id),
  };
  const reply = {
    id: "reply-id",
    sessionId: "session-a",
    routeToken: "token",
    messageId: "<reply@example.com>",
    from: "user@example.com",
    body: "next step",
    receivedAt: "2026-01-01T00:00:00.000Z",
  };
  deliverReplyToSession(pi, { isIdle: () => false }, reply);
  assert.equal(calls[0]?.options && (calls[0].options as { deliverAs: string }).deliverAs, "followUp");
  assert.deepEqual(entries, ["reply-id"]);
  assert.match(calls[0]?.text ?? "", /next step/);
});
