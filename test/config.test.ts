import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import {
  allowedReplySenders,
  imapOf,
  loadNotifySettings,
  recipients,
  setChannelEnabled,
  setDesktopUrgency,
  smtpOf,
} from "../src/config.ts";

function fixture(): { dir: string; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotity-config-"));
  return { dir, close: () => rmSync(dir, { recursive: true, force: true }) };
}

test("account config derives defaults without copying secrets", () => {
  const config = {
    smtp: { host: "smtp.example.com", user: "pi@example.com", pass: "secret" },
    imap: { host: "imap.example.com" },
    to: "user@example.com",
    reply: { allowedFrom: ["USER@example.com"] },
  };
  assert.equal(smtpOf(config)?.port, 465);
  assert.equal(imapOf(config)?.port, 993);
  assert.equal(imapOf(config)?.user, "pi@example.com");
  assert.deepEqual(recipients(config), ["user@example.com"]);
  assert.deepEqual(allowedReplySenders(config), ["user@example.com"]);
  assert.equal(smtpOf({}), null);
  assert.equal(imapOf({}), null);
});

test("legacy email switch is preserved and safe defaults apply", (t) => {
  const { dir, close } = fixture();
  t.after(close);
  writeFileSync(join(dir, "email-switch.json"), JSON.stringify({ enabled: true }));
  const settings = loadNotifySettings(dir);
  assert.equal(settings.desktop.enabled, true);
  assert.equal(settings.desktop.urgency, "critical");
  assert.equal(settings.email.enabled, true);
  assert.equal(settings.reply.enabled, false);
  assert.equal(settings.reply.pollIntervalSeconds, 45);
});

test("new settings override legacy values and updates are atomic", (t) => {
  const { dir, close } = fixture();
  t.after(close);
  writeFileSync(join(dir, "email-switch.json"), JSON.stringify({ enabled: true }));
  writeFileSync(
    join(dir, "notify.json"),
    JSON.stringify({ desktop: { enabled: false, urgency: "low" }, reply: { enabled: true, pollIntervalSeconds: 1 } }),
  );
  let settings = loadNotifySettings(dir);
  assert.equal(settings.desktop.enabled, false);
  assert.equal(settings.desktop.urgency, "low");
  assert.equal(settings.reply.enabled, true);
  assert.equal(settings.reply.pollIntervalSeconds, 15);

  setChannelEnabled("email", false, dir);
  setChannelEnabled("desktop", true, dir);
  settings = loadNotifySettings(dir);
  assert.equal(settings.email.enabled, false);
  assert.equal(settings.desktop.enabled, true);
  setDesktopUrgency("normal", dir);
  settings = loadNotifySettings(dir);
  assert.equal(settings.desktop.urgency, "normal");
  assert.equal(settings.reply.enabled, true);
  assert.equal(readFileSync(join(dir, "notify.json"), "utf8").endsWith("\n"), true);
  writeFileSync(join(dir, "notify.json"), JSON.stringify({ desktop: { urgency: "bogus" } }));
  assert.equal(loadNotifySettings(dir).desktop.urgency, "critical");
  writeFileSync(join(dir, "notify.json"), JSON.stringify({ desktop: { urgency: 123 } }));
  assert.equal(loadNotifySettings(dir).desktop.urgency, "critical");
  assert.throws(() => setDesktopUrgency("bogus" as "low", dir), /invalid desktop urgency/);
});
