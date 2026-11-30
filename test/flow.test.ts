import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { processParsedMessage } from "../src/replyd-core.ts";
import { queueReply } from "../src/queue.ts";
import { ReplyConsumer } from "../src/replies.ts";
import { saveRoute } from "../src/route.ts";
import { deliverReplyToSession } from "../src/session-replies.ts";

test("valid email reaches only its session once; spoofed mail is ignored", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-flow-"));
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
      return true;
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
  assert.equal(deliverReplyToSession(pi, { isIdle: () => false }, reply), true);
  assert.equal(calls[0]?.options && (calls[0].options as { deliverAs: string }).deliverAs, "followUp");
  assert.deepEqual(entries, ["reply-id"]);
  assert.match(calls[0]?.text ?? "", /next step/);

  assert.equal(deliverReplyToSession(pi, { isIdle: () => true }, reply), true);
  assert.equal(calls[1]?.options && (calls[1].options as { deliverAs: string }).deliverAs, "followUp");
});

test("failed session persistence is reported so the queue can quarantine the reply", () => {
  const reply = {
    id: "reply-id",
    sessionId: "session-a",
    routeToken: "token",
    messageId: "<reply@example.com>",
    from: "user@example.com",
    body: "next step",
    receivedAt: "2026-01-01T00:00:00.000Z",
  };
  const pi = {
    sendUserMessage: () => {},
    appendEntry: () => {
      throw new Error("session closed");
    },
  };
  assert.equal(deliverReplyToSession(pi, { isIdle: () => true }, reply), false);
});

test("failed and mismatched replies are quarantined without blocking later mail", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-quarantine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const base = {
    sessionId: "session-a",
    routeToken: "token",
    from: "user@example.com",
  };
  const failed = queueReply(dir, {
    ...base,
    id: "failed",
    messageId: "<failed@example.com>",
    body: "failed",
    receivedAt: "2026-01-01T00:00:00.000Z",
  });
  const mismatch = queueReply(dir, {
    ...base,
    id: "mismatch",
    messageId: "<mismatch@example.com>",
    body: "mismatch",
    receivedAt: "2026-01-01T00:00:01.000Z",
  });
  writeFileSync(
    mismatch.path,
    JSON.stringify({ ...JSON.parse(readFileSync(mismatch.path, "utf8")), sessionId: "session-b" }),
  );
  queueReply(dir, {
    ...base,
    id: "good",
    messageId: "<good@example.com>",
    body: "good",
    receivedAt: "2026-01-01T00:00:02.000Z",
  });
  const received: string[] = [];
  const consumer = new ReplyConsumer({
    agentDir: dir,
    sessionId: "session-a",
    processedIds: new Set(),
    onReply: async (reply) => {
      received.push(reply.body);
      return reply.body !== "failed";
    },
  });
  await consumer.scan();
  consumer.close();
  assert.deepEqual(received, ["failed", "good"]);
  assert.equal(existsSync(`${failed.path}.failed`), true);
  assert.equal(existsSync(`${mismatch.path}.mismatch`), true);
  assert.equal(existsSync(join(dir, "notify", "replies", "session-a", "good.json")), false);
});
