import assert from "node:assert/strict";
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { pollWithClient } from "../src/poll.ts";
import { replyDirectory } from "../src/queue.ts";
import { saveRoute } from "../src/route.ts";

test("mailbox polling connects before lock and fetches sources outside the list operation", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-poll-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  writeFileSync(join(dir, "notify-email.json"), JSON.stringify({ reply: { allowedFrom: ["user@example.com"] } }));
  const route = saveRoute({ agentDir: dir, sessionId: "session-a", messageId: "<notice@example.com>", ttlDays: 7 });
  const source = Buffer.from([
    "From: user@example.com",
    "To: pi@example.com",
    "Message-ID: <reply@example.com>",
    "In-Reply-To: <notice@example.com>",
    `Subject: Re: pi [pi-reply:${route.token}]`,
    "Content-Type: text/plain; charset=utf-8",
    "",
    "Continue from email",
  ].join("\r\n"));
  const calls: string[] = [];
  const client = {
    mailbox: { uidValidity: 1, uidNext: 2 },
    connect: async () => {
      calls.push("connect");
    },
    getMailboxLock: async (_mailbox: string) => {
      calls.push("lock");
      assert.equal(calls.at(-2), "connect");
      return { release: () => calls.push("release") };
    },
    fetchAll: async (_range: unknown, _query: unknown, _options: unknown) => {
      calls.push("fetchAll");
      return [{ uid: 1, size: source.length }];
    },
    fetchOne: async (uid: number, _query: unknown, _options: unknown) => {
      calls.push(`fetchOne:${uid}`);
      return { uid, source };
    },
  };
  const imap = {
    host: "imap.example.com",
    port: 993,
    secure: true,
    user: "pi@example.com",
    pass: "secret",
    mailbox: "INBOX",
  };
  await pollWithClient(client, dir, imap);
  assert.deepEqual(calls, ["connect", "lock", "fetchAll", "fetchOne:1", "release"]);
  assert.equal(readdirSync(replyDirectory(dir, "session-a")).filter((file) => file.endsWith(".json")).length, 1);
  await pollWithClient(client, dir, imap);
  assert.equal(calls.filter((call) => call === "fetchOne:1").length, 1);
});
