import assert from "node:assert/strict";
import test from "node:test";
import { renderMarkdown } from "../src/render.ts";

test("raw HTML in model output is escaped in email", () => {
  const html = renderMarkdown("before\n\n<img src=https://example.com/tracker>\n\n**after**\n\n[bad](javascript:alert(1))");
  assert.equal(html.includes("<img"), false);
  assert.equal(html.includes("&lt;img"), true);
  assert.equal(html.includes("<strong>after</strong>"), true);
  assert.equal(html.toLowerCase().includes("href=\"javascript:"), false);
});
