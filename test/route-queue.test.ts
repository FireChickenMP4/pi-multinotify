import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { queueReply, readReplyFile } from "../src/queue.ts";
import { lookupRoute, routeScanLowerBound, saveRoute } from "../src/route.ts";

test("routes resolve by Message-ID and subject token, and expire", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-route-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const now = Date.parse("2026-01-01T00:00:00Z");
  const route = saveRoute({ agentDir: dir, sessionId: "session-a", messageId: "<one@example.com>", ttlDays: 7, now });
  assert.equal(
    lookupRoute(dir, { inReplyTo: "<one@example.com>", subject: "Re: pi" }, now)?.sessionId,
    "session-a",
  );
  assert.equal(
    lookupRoute(dir, { subject: `Re: pi [pi-reply:${route.token}]` }, now)?.token,
    route.token,
  );
  assert.equal(lookupRoute(dir, { inReplyTo: "<one@example.com>" }, now + 8 * 86400_000), undefined);
  assert.deepEqual(routeScanLowerBound(dir, now), new Date(now));
  assert.equal(routeScanLowerBound(dir, now + 8 * 86400_000), undefined);
});

test("reply queue writes validated JSON atomically and never clobbers an ID", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-queue-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const reply = {
    id: "message-id-hash",
    sessionId: "session-a",
    routeToken: "token",
    messageId: "<reply@example.com>",
    from: "user@example.com",
    body: "continue",
    receivedAt: "2026-01-01T00:00:00.000Z",
  };
  const first = queueReply(dir, reply);
  const second = queueReply(dir, { ...reply, body: "changed" });
  assert.equal(first.queued, true);
  assert.equal(second.queued, false);
  assert.equal(readReplyFile(first.path).body, "continue");
  assert.deepEqual(JSON.parse(readFileSync(first.path, "utf8")), reply);
});
