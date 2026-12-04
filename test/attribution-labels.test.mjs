import assert from "node:assert/strict";
import test from "node:test";
import {
  normalizeAttributionValue,
  normalizeAttributionValues,
  toWireAttributionValues
} from "../dist/client/attribution-labels.js";

// GET-10991 — the attribution labels were renamed. Responses may carry either
// vocabulary; requests go out in the old one, which every API deploy accepts.

test("normalizeAttributionValue maps old values and keeps everything else", () => {
  assert.equal(normalizeAttributionValue("direct_reply"), "sourced_direct");
  assert.equal(normalizeAttributionValue("competitive_deal"), "heads_up");
  assert.equal(normalizeAttributionValue("influenced"), "influenced");
  assert.equal(normalizeAttributionValue("not_attributed"), "not_attributed");
  assert.equal(normalizeAttributionValue(undefined), "");
});

test("normalizeAttributionValues dedupes old and new spellings of one label", () => {
  assert.deepEqual(normalizeAttributionValues(["assisted", "influenced"]), [
    "influenced"
  ]);
});

test("toWireAttributionValues sends the old vocabulary for old and new inputs", () => {
  assert.deepEqual(
    toWireAttributionValues([
      "sourced_direct",
      "direct_reply",
      "sourced_inbound",
      "influenced",
      "spotted_early",
      "heads_up",
      "not_attributed"
    ]),
    [
      "direct_reply",
      "driven",
      "assisted",
      "detected",
      "competitive_deal",
      "not_attributed"
    ]
  );
});
