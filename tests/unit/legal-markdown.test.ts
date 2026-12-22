import { test } from "node:test";
import assert from "node:assert/strict";
import { parseLegalBlocks, parseLegalInline } from "@/lib/legal/markdown";
import { TERMS_MARKDOWN } from "@/content/legal/terms";
import { PRIVACY_MARKDOWN } from "@/content/legal/privacy";

test("parses headings, bullet lists and paragraphs", () => {
  const blocks = parseLegalBlocks("## One\n\nHello there\nsecond line\n\n- a\n- b\n\n### Sub");
  assert.deepEqual(blocks, [
    { kind: "h2", text: "One" },
    { kind: "p", text: "Hello there second line" },
    { kind: "ul", items: ["a", "b"] },
    { kind: "h3", text: "Sub" },
  ]);
});

test("never emits raw HTML: angle brackets stay literal text", () => {
  const segs = parseLegalInline("<script>alert(1)</script>");
  assert.deepEqual(segs, [{ kind: "text", text: "<script>alert(1)</script>" }]);
});

test("links only allow https and mailto targets", () => {
  assert.deepEqual(parseLegalInline("[ok](https://example.com)"), [{ kind: "link", text: "ok", href: "https://example.com" }]);
  assert.deepEqual(parseLegalInline("[mail](mailto:a@b.co)"), [{ kind: "link", text: "mail", href: "mailto:a@b.co" }]);
  assert.deepEqual(parseLegalInline("[bad](javascript:alert(1))"), [{ kind: "text", text: "bad" }]);
});

test("bold segments are parsed", () => {
  assert.deepEqual(parseLegalInline("a **b** c"), [
    { kind: "text", text: "a " },
    { kind: "strong", text: "b" },
    { kind: "text", text: " c" },
  ]);
});

test("owner-supplied documents parse with no leftover placeholders", () => {
  for (const src of [TERMS_MARKDOWN, PRIVACY_MARKDOWN]) {
    assert.ok(parseLegalBlocks(src).length > 10);
    assert.ok(!/\[Insert|must be completed before publication|must be verified against production/i.test(src));
  }
});
