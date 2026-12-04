// GET-10991 — the attribution labels were renamed to the names customers
// read (direct_reply -> sourced_direct, driven -> sourced_inbound, assisted ->
// influenced, detected -> spotted_early, competitive_deal -> heads_up). Mirror
// of LEGACY_ATTRIBUTION_LABELS in letterbox
// (src/utils/competitor-attribution-label.js). The old values are accepted as
// input and mapped wherever this server reads a label, since an API deploy
// older than the rename, or a record its migration has not rewritten yet,
// still sends them.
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
  return LEGACY_ATTRIBUTION_VALUES[text] || text;
}

/** Old values mapped to new ones, duplicates dropped, order kept. */
export function normalizeAttributionValues(
  values: readonly unknown[]
): string[] {
  return [...new Set(values.map(normalizeAttributionValue))];
}

const WIRE_ATTRIBUTION_VALUES: Record<string, string> = Object.fromEntries(
  Object.entries(LEGACY_ATTRIBUTION_VALUES).map(([oldValue, newValue]) => [
    newValue,
    oldValue
  ])
);

/**
 * GET-10991 — what goes in the outreach_attribution query parameter: the OLD
 * values. Both the API from before the rename and the one after accept them
 * (the new one reads them as deprecated aliases), while the API from before the rename
 * rejects the new ones. Sending the old values lets this server deploy
 * before or after letterbox. Responses are read with normalizeAttributionValue,
 * so either vocabulary coming back works. Switch to the new values once every
 * environment runs the renamed API.
 */
export function toWireAttributionValues(values: readonly unknown[]): string[] {
  return normalizeAttributionValues(values).map(
    (value) => WIRE_ATTRIBUTION_VALUES[value] || value
  );
}
