import assert from "node:assert/strict";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { deliverEmail, sendMailWithTransport } from "../src/email.ts";

test("SMTP MIME sending uses text and inline HTML and always closes the transport", async () => {
  let mail: Record<string, unknown> = {};
  let closed = false;
  const transport = {
    sendMail: async (value: Record<string, unknown>) => {
      mail = value;
      return { messageId: "<notice@example.com>" };
    },
    close: () => {
      closed = true;
    },
  };
  const messageId = await sendMailWithTransport(
    transport,
    { host: "smtp.example.com", port: 465, secure: true, user: "pi@example.com", pass: "secret" },
    ["user@example.com"],
    "subject",
    "**body**",
  );
  assert.equal(messageId, "<notice@example.com>");
  assert.equal(mail.text, "**body**");
  assert.match(String(mail.messageId), /^<[^>]+@example.com>$/);
  assert.match(String(mail.html), /<strong>body<\/strong>/);
  assert.equal(closed, true);
});

test("email dry-run requires no SMTP account and leaves a diagnostic", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-email-"));
  const previous = process.env.PI_NOTIFY_EMAIL_DRY;
  process.env.PI_NOTIFY_EMAIL_DRY = "1";
  t.after(() => {
    if (previous === undefined) delete process.env.PI_NOTIFY_EMAIL_DRY;
    else process.env.PI_NOTIFY_EMAIL_DRY = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const result = await deliverEmail({ kind: "test", subject: "dry run", body: "body", sessionId: "s1" }, dir);
  assert.match(result, /dry-run/);
  assert.equal(existsSync(join(dir, "logs", "notify.log")), true);
});
