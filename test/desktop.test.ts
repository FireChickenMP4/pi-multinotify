import assert from "node:assert/strict";
import test from "node:test";
import { sendDesktop } from "../src/desktop.ts";

test("desktop notification uses argv and caps the body", async () => {
  let args: string[] = [];
  await sendDesktop(
    { kind: "idle", subject: "pi; not a shell", body: "x".repeat(1000), sessionId: "s1" },
    async (argv) => {
      args = argv;
    },
  );
  assert.equal(args.includes("pi; not a shell"), true);
  assert.equal(args.at(-1)?.length, 400);
  assert.equal(args[0], "--app-name=pi");
});
