import assert from "node:assert/strict";
import test from "node:test";
import { promptNotificationText } from "../src/prompt.ts";

function contextWithToolCall(name: string, args: unknown) {
  return {
    sessionManager: {
      getBranch: () => [
        {
          type: "message",
          message: {
            role: "assistant",
            content: [{ type: "toolCall", name, arguments: args }],
          },
        },
      ],
    },
  };
}

test("custom question prompt includes the actual question and options", () => {
  const ctx = contextWithToolCall("question", {
    header: "Deploy",
    question: "Which environment should be used?",
    options: [
      { label: "Staging", description: "Run a safe rehearsal" },
      { label: "Production" },
    ],
  });
  const text = promptNotificationText({ kind: "custom" }, ctx);
  assert.match(text, /Which environment should be used/);
  assert.match(text, /1\. Staging - Run a safe rehearsal/);
  assert.match(text, /2\. Production/);
  assert.match(text, /Deploy/);
  assert.doesNotMatch(text, /^custom$/);
});

test("multi-question payloads and multi-select are supported", () => {
  const ctx = contextWithToolCall("question", {
    questions: [{ question: "Pick targets", multiSelect: true, options: [{ label: "A" }, { label: "B" }] }],
  });
  const text = promptNotificationText({ kind: "custom" }, ctx);
  assert.match(text, /Pick targets/);
  assert.match(text, /Multiple selections allowed/);
});

test("an unrelated custom UI does not reuse an older question", () => {
  const ctx = {
    sessionManager: {
      getBranch: () => [
        {
          type: "message",
          message: {
            role: "assistant",
            content: [{ type: "toolCall", name: "question", arguments: { question: "Old question" } }],
          },
        },
        { type: "message", message: { role: "assistant", content: "New final answer" } },
      ],
    },
  };
  assert.equal(promptNotificationText({ kind: "custom" }, ctx), "custom");
  assert.equal(promptNotificationText({ kind: "confirm", title: "Apply changes?" }, ctx), "confirm: Apply changes?");
});
