import assert from "node:assert/strict";
import test from "node:test";
import { lastAssistantText } from "../src/transcript.ts";

test("final assistant text skips tool-call messages and is capped", () => {
  const entries = [
    { type: "message", message: { role: "assistant", content: [{ type: "text", text: "earlier" }] } },
    {
      type: "message",
      message: {
        role: "assistant",
        content: [
          { type: "text", text: "working" },
          { type: "toolCall", name: "bash" },
        ],
      },
    },
  ];
  assert.equal(lastAssistantText({ sessionManager: { getBranch: () => entries } }), "earlier");
  const long = [{ type: "message", message: { role: "assistant", content: "x".repeat(5000) } }];
  assert.equal(lastAssistantText({ sessionManager: { getBranch: () => long } }).length, 4000);
});
