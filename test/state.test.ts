/**
 * Purpose: Verify the pure stash-state helpers used by the pi-stash extension.
 * Responsibilities: Cover hydration, stack push behavior, draft removal, selection clamping, and preview formatting.
 * Scope: Unit tests for extensions/state.ts only.
 * Usage: Run with `npm test`.
 * Invariants/Assumptions: Tests avoid pi runtime dependencies and assert only stable helper behavior.
 */

import assert from "node:assert/strict";
import { test as nodeTest } from "node:test";

import {
  clampSelectedIndex,
  countLabel,
  hydrateState,
  previewDraft,
  pushDraft,
  STASH_ENTRY_TYPE,
  withoutDraft,
} from "../extensions/state.ts";

nodeTest("hydrateState returns the latest valid stash snapshot", () => {
  const state = hydrateState([
    { type: "custom", customType: STASH_ENTRY_TYPE, data: { drafts: ["older"] } },
    { type: "custom", customType: "other-extension", data: { drafts: ["ignore"] } },
    { type: "custom", customType: STASH_ENTRY_TYPE, data: { drafts: ["newest", "older"] } },
  ]);

  assert.deepEqual(state, ["newest", "older"]);
});

nodeTest("hydrateState ignores malformed snapshots", () => {
  const state = hydrateState([
    { type: "custom", customType: STASH_ENTRY_TYPE, data: { drafts: ["ok", 42] } },
    { type: "message", customType: STASH_ENTRY_TYPE, data: { drafts: ["wrong type"] } },
  ]);

  assert.deepEqual(state, []);
});

nodeTest("pushDraft keeps newest drafts first and enforces the limit", () => {
  const drafts = Array.from({ length: 10 }, (_, index) => `draft-${index}`);
  const next = pushDraft(drafts, "fresh");

  assert.equal(next.length, 10);
  assert.equal(next[0], "fresh");
  assert.equal(next.at(-1), "draft-8");
});

nodeTest(
  "withoutDraft removes preferredIndex when matched or falls back to the newest match",
  () => {
    assert.deepEqual(withoutDraft(["same", "other", "same"], "same"), ["other", "same"]);
    assert.deepEqual(withoutDraft(["same", "other", "same"], "same", 2), ["same", "other"]);
    assert.deepEqual(withoutDraft(["fresh", "same", "other", "same"], "same", 2), [
      "fresh",
      "other",
      "same",
    ]);
    assert.deepEqual(withoutDraft(["same", "other", "same"], "same", -1), ["other", "same"]);
    assert.deepEqual(withoutDraft(["same", "other", "same"], "same", 1.5), ["other", "same"]);
    assert.deepEqual(withoutDraft(["same", "other", "same"], "same", 9), ["other", "same"]);
    assert.deepEqual(withoutDraft(["other"], "missing"), ["other"]);
  },
);

nodeTest("clampSelectedIndex keeps picker selection in bounds", () => {
  assert.equal(clampSelectedIndex(-1, 3), 0);
  assert.equal(clampSelectedIndex(99, 3), 2);
  assert.equal(clampSelectedIndex(5, 0), 0);
});

nodeTest("previewDraft flattens whitespace and truncates long drafts", () => {
  assert.equal(previewDraft("hello\n\nworld"), "hello world");
  assert.equal(previewDraft("abcdefghij", 6), "abcde…");
  assert.equal(
    previewDraft("\x1b[31mred\x1b[0m \x1b]8;;https://example.com\x07link\x1b]8;;\x07"),
    "red link",
  );
  assert.equal(previewDraft("a\x07b\x9bd"), "a b d");
  assert.doesNotMatch(previewDraft("a\x1b[1Ab"), /[\u0000-\u001f\u007f-\u009f]/);
  assert.equal(previewDraft("😀😁😂😃😄", 6), "😀😁…");
});

nodeTest("countLabel pluralizes draft counts", () => {
  assert.equal(countLabel(1), "1 draft");
  assert.equal(countLabel(2), "2 drafts");
});
