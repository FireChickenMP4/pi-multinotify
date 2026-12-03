import assert from "node:assert/strict";
import test from "node:test";
import { sendDesktop, type DesktopInvocation } from "../src/desktop.ts";

test("linux notification uses notify-send argv and caps the body", async () => {
  let invocation: DesktopInvocation | undefined;
  await sendDesktop(
    { kind: "idle", subject: "pi; not a shell", body: "x".repeat(1000), sessionId: "s1" },
    "critical",
    async (value) => {
      invocation = value;
    },
    "linux",
  );
  assert.equal(invocation?.command, "notify-send");
  assert.equal(invocation?.args.includes("pi; not a shell"), true);
  assert.equal(invocation?.args.at(-1)?.length, 400);
  assert.equal(invocation?.args[0], "--app-name=pi");
  assert.equal(invocation?.args.includes("--urgency=critical"), true);
});

test("linux desktop urgency is configurable", async () => {
  let invocation: DesktopInvocation | undefined;
  await sendDesktop(
    { kind: "idle", subject: "pi", body: "body", sessionId: "s1" },
    "low",
    async (value) => {
      invocation = value;
    },
    "linux",
  );
  assert.equal(invocation?.args.includes("--urgency=low"), true);
});

test("windows notification runs Windows PowerShell with text passed through the environment", async () => {
  let invocation: DesktopInvocation | undefined;
  await sendDesktop(
    { kind: "idle", subject: "pi; & $x", body: "y".repeat(1000), sessionId: "s1" },
    "critical",
    async (value) => {
      invocation = value;
    },
    "win32",
  );
  assert.equal(invocation?.command.endsWith("powershell.exe"), true);
  assert.deepEqual(invocation?.args.slice(0, 3), ["-NoProfile", "-NonInteractive", "-Command"]);
  assert.equal(invocation?.args[3]?.includes("Windows.UI.Notifications.ToastNotificationManager"), true);
  assert.equal(invocation?.env.PI_NOTIFY_TITLE, "pi; & $x");
  assert.equal(invocation?.env.PI_NOTIFY_BODY?.length, 400);
  assert.equal(invocation?.env.PI_NOTIFY_DURATION, "long");
});

test("windows urgency below critical uses a short toast", async () => {
  let invocation: DesktopInvocation | undefined;
  await sendDesktop(
    { kind: "idle", subject: "pi", body: "body", sessionId: "s1" },
    "normal",
    async (value) => {
      invocation = value;
    },
    "win32",
  );
  assert.equal(invocation?.env.PI_NOTIFY_DURATION, "short");
});

test("unsupported platforms fail instead of spawning a missing command", async () => {
  await assert.rejects(
    sendDesktop({ kind: "idle", subject: "pi", body: "body", sessionId: "s1" }, "normal", async () => {}, "darwin"),
    /unsupported on darwin/,
  );
});
