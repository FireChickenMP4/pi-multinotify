import assert from "node:assert/strict";
import test from "node:test";
import { dismissQuestionPrompt, escapeChannel, injectEscape } from "../src/inject.ts";

test("escapeChannel prefers tmux, then wezterm, then none", () => {
  assert.equal(escapeChannel({ TMUX_PANE: "%3", WEZTERM_PANE: "0" }), "tmux");
  assert.equal(escapeChannel({ WEZTERM_PANE: "0" }), "wezterm");
  assert.equal(escapeChannel({}), "none");
  assert.equal(escapeChannel({ TMUX_PANE: "", WEZTERM_PANE: "" }), "none");
});

test("injectEscape sends Escape to the owning tmux pane", async () => {
  const calls: Array<{ command: string; args: string[] }> = [];
  const channel = await injectEscape({ TMUX_PANE: "%3" }, async (command, args) => {
    calls.push({ command, args });
  });
  assert.equal(channel, "tmux");
  assert.deepEqual(calls, [{ command: "tmux", args: ["send-keys", "-t", "%3", "Escape"] }]);
});

test("injectEscape sends a raw ESC byte to the owning wezterm pane", async () => {
  const calls: Array<{ command: string; args: string[] }> = [];
  const channel = await injectEscape({ WEZTERM_PANE: "0" }, async (command, args) => {
    calls.push({ command, args });
  });
  assert.equal(channel, "wezterm");
  assert.deepEqual(calls, [
    { command: "wezterm", args: ["cli", "send-text", "--no-paste", "--pane-id", "0", "\x1b"] },
  ]);
});

test("injectEscape without a terminal channel runs nothing", async () => {
  let called = false;
  const channel = await injectEscape({}, async () => {
    called = true;
  });
  assert.equal(channel, "none");
  assert.equal(called, false);
});

test("dismissQuestionPrompt skips injection when no question is open", async () => {
  let called = false;
  const attempted = await dismissQuestionPrompt(
    false,
    () => {},
    async () => {
      called = true;
      return "tmux";
    },
  );
  assert.equal(attempted, false);
  assert.equal(called, false);
});

test("dismissQuestionPrompt injects once per prompt window and logs the channel", async () => {
  const logs: string[] = [];
  const attempted = await dismissQuestionPrompt(true, (message) => logs.push(message), async () => "wezterm");
  assert.equal(attempted, true);
  assert.deepEqual(logs, ["reply: sent Escape request via wezterm to dismiss question prompt"]);
});

test("dismissQuestionPrompt without a channel still reports the attempt", async () => {
  const logs: string[] = [];
  const attempted = await dismissQuestionPrompt(true, (message) => logs.push(message), async () => "none");
  assert.equal(attempted, true);
  assert.match(logs[0] ?? "", /no tmux\/wezterm channel/);
});

test("dismissQuestionPrompt swallows injection failures and does not retry the window", async () => {
  const logs: string[] = [];
  const attempted = await dismissQuestionPrompt(true, (message) => logs.push(message), async () => {
    throw new Error("tmux exited 1");
  });
  assert.equal(attempted, true);
  assert.match(logs[0] ?? "", /Escape injection failed: tmux exited 1/);
});

test("injectEscape propagates runner failures", async () => {
  await assert.rejects(
    injectEscape({ TMUX_PANE: "%3" }, async () => {
      throw new Error("tmux exited 1");
    }),
    /tmux exited 1/,
  );
});
