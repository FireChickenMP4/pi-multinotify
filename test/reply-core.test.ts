import assert from "node:assert/strict";
import test from "node:test";
import { initialCursor, senderAllowed, stripQuotedReply } from "../src/replyd-core.ts";

test("quoted history is removed from plain text replies", () => {
  const text = "Continue with option B\r\n\r\nOn Thu, Jan 1, 2026 at 8:00 AM pi wrote:\r\n> old instruction";
  assert.equal(stripQuotedReply(text), "Continue with option B");
  assert.equal(stripQuotedReply("> only a quote"), "");
  assert.equal(stripQuotedReply("New line\n-----Original Message-----\nold"), "New line");
  assert.equal(stripQuotedReply("2\n\n---- 回复的原邮件 ----\n| 发件人 | pi |"), "2");
  assert.equal(stripQuotedReply("2\n---- 原始邮件 ----\nold"), "2");
});

test("sender allowlist is exact and case-insensitive", () => {
  assert.equal(senderAllowed(["User@Example.com"], ["user@example.com"]), true);
  assert.equal(senderAllowed(["attacker@example.net"], ["user@example.com"]), false);
  assert.equal(senderAllowed([], ["user@example.com"]), false);
});

test("first run and UIDVALIDITY changes skip mailbox history", () => {
  const identity = { host: "imap.example.com", mailbox: "INBOX", user: "pi@example.com" };
  assert.deepEqual(initialCursor(undefined, 10, 101, identity), { ...identity, lastUid: 100, uidValidity: 10 });
  assert.deepEqual(
    initialCursor({ ...identity, lastUid: 20, uidValidity: 9 }, 10, 101, identity),
    { ...identity, lastUid: 100, uidValidity: 10 },
  );
  assert.deepEqual(
    initialCursor({ ...identity, lastUid: 20, uidValidity: 10 }, 10, 101, identity),
    { ...identity, lastUid: 20, uidValidity: 10 },
  );
  assert.deepEqual(
    initialCursor(undefined, 10, 101, identity, true),
    { ...identity, lastUid: 0, uidValidity: 10 },
  );
  assert.deepEqual(
    initialCursor({ ...identity, lastUid: 20, uidValidity: 10 }, 10, 101, { ...identity, mailbox: "Archive" }),
    { ...identity, mailbox: "Archive", lastUid: 100, uidValidity: 10 },
  );
  assert.deepEqual(
    initialCursor({ ...identity, lastUid: 20, uidValidity: 10 }, 10, 101, { ...identity, user: "other@example.com" }),
    { ...identity, user: "other@example.com", lastUid: 100, uidValidity: 10 },
  );
});
