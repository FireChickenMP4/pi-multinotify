import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadNotifySettings, setChannelEnabled } from "../src/config.ts";

function fixture(): { dir: string; close: () => void } {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotity-config-"));
  return { dir, close: () => rmSync(dir, { recursive: true, force: true }) };
}

test("legacy email switch is preserved and safe defaults apply", (t) => {
  const { dir, close } = fixture();
  t.after(close);
  writeFileSync(join(dir, "email-switch.json"), JSON.stringify({ enabled: true }));
  const settings = loadNotifySettings(dir);
  assert.equal(settings.desktop.enabled, true);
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
    JSON.stringify({ desktop: { enabled: false }, reply: { enabled: true, pollIntervalSeconds: 1 } }),
  );
  let settings = loadNotifySettings(dir);
  assert.equal(settings.desktop.enabled, false);
  assert.equal(settings.reply.enabled, true);
  assert.equal(settings.reply.pollIntervalSeconds, 15);

  setChannelEnabled("email", false, dir);
  setChannelEnabled("desktop", true, dir);
  settings = loadNotifySettings(dir);
  assert.equal(settings.email.enabled, false);
  assert.equal(settings.desktop.enabled, true);
  assert.equal(settings.reply.enabled, true);
  assert.equal(readFileSync(join(dir, "notify.json"), "utf8").endsWith("\n"), true);
});
