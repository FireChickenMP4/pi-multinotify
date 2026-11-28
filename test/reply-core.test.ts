import assert from "node:assert/strict";
import test from "node:test";
import { initialCursor, senderAllowed, stripQuotedReply } from "../src/replyd-core.ts";

test("quoted history is removed from plain text replies", () => {
  const text = "Continue with option B\r\n\r\nOn Thu, Jan 1, 2026 at 8:00 AM pi wrote:\r\n> old instruction";
  assert.equal(stripQuotedReply(text), "Continue with option B");
  assert.equal(stripQuotedReply("> only a quote"), "");
  assert.equal(stripQuotedReply("New line\n-----Original Message-----\nold"), "New line");
});

test("sender allowlist is exact and case-insensitive", () => {
  assert.equal(senderAllowed(["User@Example.com"], ["user@example.com"]), true);
  assert.equal(senderAllowed(["attacker@example.net"], ["user@example.com"]), false);
  assert.equal(senderAllowed([], ["user@example.com"]), false);
});

test("first run and UIDVALIDITY changes skip mailbox history", () => {
  assert.deepEqual(initialCursor(undefined, 10, 101), { lastUid: 100, uidValidity: 10 });
  assert.deepEqual(
    initialCursor({ lastUid: 20, uidValidity: 9 }, 10, 101),
    { lastUid: 100, uidValidity: 10 },
  );
  assert.deepEqual(
    initialCursor({ lastUid: 20, uidValidity: 10 }, 10, 101),
    { lastUid: 20, uidValidity: 10 },
  );
});
