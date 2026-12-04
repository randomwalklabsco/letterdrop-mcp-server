// GET-10991 — the attribution labels were renamed to the names customers
// read (direct_reply -> sourced_direct, driven -> sourced_inbound, assisted ->
// influenced, detected -> spotted_early, competitive_deal -> heads_up). Mirror
// of LEGACY_ATTRIBUTION_LABELS in letterbox
// (src/utils/competitor-attribution-label.js). The old values are accepted as
// input and mapped wherever this server reads a label, since a record the
// migration has not rewritten yet can still carry them. That covers READS
// only: filters always go out with the new names, which only letterbox #9667
// and later accept, so deploy this server after letterbox.
export const LEGACY_ATTRIBUTION_VALUES: Record<string, string> = {
  direct_reply: "sourced_direct",
  driven: "sourced_inbound",
  assisted: "influenced",
  detected: "spotted_early",
  competitive_deal: "heads_up"
};

/** A label in the current vocabulary: an old value is mapped, anything else is kept. */
export function normalizeAttributionValue(value: unknown): string {
  const text = value === undefined || value === null ? "" : String(value);
  return Object.hasOwn(LEGACY_ATTRIBUTION_VALUES, text)
    ? LEGACY_ATTRIBUTION_VALUES[text]
    : text;
}

/** Old values mapped to new ones, duplicates dropped, order kept. */
export function normalizeAttributionValues(
  values: readonly unknown[]
): string[] {
  return [...new Set(values.map(normalizeAttributionValue))];
}

/**
 * attribution_label_counts with every label in the current vocabulary: each
 * count map (meetings, accounts, ...) is re-keyed, adding counts when an old
 * and a new key land on the same label, and label order lists are mapped.
 */
export function normalizeAttributionLabelCounts(counts: unknown): unknown {
  if (!counts || typeof counts !== "object" || Array.isArray(counts)) {
    return counts;
  }
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(counts)) {
    if (Array.isArray(value)) {
      out[key] = normalizeAttributionValues(value);
    } else if (value && typeof value === "object") {
      const merged: Record<string, unknown> = {};
      for (const [label, count] of Object.entries(value)) {
        const next = normalizeAttributionValue(label);
        const prior = merged[next];
        merged[next] =
          typeof prior === "number" && typeof count === "number"
            ? prior + count
            : count;
      }
      out[key] = merged;
    } else {
      out[key] = value;
    }
  }
  return out;
}
