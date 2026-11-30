import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { loadCursor, saveCursor } from "../src/replyd-state.ts";

test("IMAP cursor survives a process restart", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "pi-multinotify-state-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(loadCursor(dir), undefined);
  saveCursor(dir, { host: "imap.example.com", mailbox: "INBOX", user: "pi@example.com", lastUid: 42, uidValidity: 7 });
  assert.deepEqual(loadCursor(dir), { host: "imap.example.com", mailbox: "INBOX", user: "pi@example.com", lastUid: 42, uidValidity: 7 });
});
