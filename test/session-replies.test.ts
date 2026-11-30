import assert from "node:assert/strict";
import test from "node:test";
import { collectProcessedReplyIds, deliverReplyToSession, REPLY_ENTRY_TYPE } from "../src/session-replies.ts";

function customEntry(customType: string, id: unknown) {
  return { type: "custom", customType, data: { id } };
}

test("processed reply ids include current and legacy entry types", () => {
  const ids = collectProcessedReplyIds([
    customEntry(REPLY_ENTRY_TYPE, "current"),
    customEntry("pi-multinotity-reply", "legacy"),
  ]);
  assert.deepEqual([...ids], ["current", "legacy"]);
});

test("processed reply ids skip unrelated entries", () => {
  const ids = collectProcessedReplyIds([
    { type: "message", role: "user", content: "hi" },
    customEntry("quota-widget", "other"),
    { type: "custom", customType: REPLY_ENTRY_TYPE, data: { id: 7 } },
    { type: "custom", data: { id: "no-type" } },
  ]);
  assert.deepEqual([...ids], []);
});

test("delivered reply appends the current entry type", () => {
  const written: Array<{ customType: string; id: string }> = [];
  const sent: string[] = [];
  const ok = deliverReplyToSession(
    {
      sendUserMessage: (text) => void sent.push(text),
      appendEntry: (customType, data) => void written.push({ customType, id: data.id }),
    },
    { isIdle: () => true },
    { id: "abc", body: "approved" } as never,
  );
  assert.equal(ok, true);
  assert.deepEqual(sent, ["[Email reply]\napproved"]);
  assert.deepEqual(written, [{ customType: REPLY_ENTRY_TYPE, id: "abc" }]);
});
