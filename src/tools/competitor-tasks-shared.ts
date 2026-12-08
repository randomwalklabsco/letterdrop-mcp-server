/**
 * plumbing shared by the task-oriented competitor tools: paged
 * /api/v2/accounts reads and compact output. The reasoning lives in
 * src/client/competitor-v2-tasks.ts.
 */
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import {
  addDaysIso,
  todayIso,
  toV2FilterPairs,
  type Row
} from "../client/competitor-v2-tasks.js";
import { toPublishedRecord } from "../client/business-contact.js";

export const V2_PAGE_SIZE = 100;

export interface AccountPages {
  rows: Row[];
  meta: Row;
  has_more: boolean;
  /** Every account the query matched (pagination.total), read or not. */
  total: number;
}

/**
 * Read up to `maxRows` accounts for one query, following next_cursor. Later
 * pages of a query are served from the API's cache, so only the first costs
 * a table read.
 */
export async function readAccountPages(
  client: LetterboxClient,
  query: QueryPairs,
  {
    maxRows = V2_PAGE_SIZE,
    fields,
    include = []
  }: { maxRows?: number; fields: string[]; include?: string[] }
): Promise<AccountPages> {
  const pageSize = Math.min(V2_PAGE_SIZE, Math.max(1, maxRows));
  const shape: QueryPairs = [
    ["fields", fields.join(",")],
    ["include", include.join(",")],
    ["page_size", String(pageSize)]
  ];
  const rows: Row[] = [];
  let meta: Row = {};
  let cursor: string | null = null;
  let hasMore = false;
  let total = 0;
  do {
    const page: Row | null = await client.getApiV2<Row>(
      "/accounts",
      cursor ? [["cursor", cursor], ...shape] : [...query, ...shape]
    );
    if (!cursor) {
      meta = page?.meta || {};
      total = Number(page?.pagination?.total) || 0;
    }
    rows.push(...((page?.data?.accounts as Row[]) || []));
    hasMore = Boolean(page?.pagination?.has_more);
    cursor =
      hasMore && rows.length < maxRows
        ? page?.pagination?.next_cursor || null
        : null;
  } while (cursor);
  return {
    rows: rows.slice(0, maxRows),
    meta,
    has_more: hasMore || rows.length > maxRows,
    total: Math.max(total, rows.length)
  };
}

export const toFieldList = (value: unknown): string[] =>
  (Array.isArray(value) ? value : String(value || "").split(","))
    .map((field) => String(field).trim())
    .filter(Boolean);

/**
 * Compact JSON: these tools are sized for an agent's context. Every person in
 * the output is reduced to business contact details on the way out.
 */
export const toToolOutput = (value: unknown) =>
  JSON.stringify(toPublishedRecord(value));

export const dataAsOf = (meta: Row) => meta?.data_as_of || "";

/**
 * The filters an /analytics/* read takes. Analytics take an explicit period,
 * never a rolling window: a latest_signal_within_days becomes the
 * latest_signal_after date it means (the later one wins when both are given).
 * They take no filter[...] either (letterbox AnalyticsQueryV2 is strict), so
 * row filters are left out (see hasRowFilters).
 */
export function toAnalyticsFilterPairs(args: Row): QueryPairs {
  const pairs = toV2FilterPairs(args).filter(
    ([name]) =>
      !/_within_days$|_older_than_days$/.test(name) &&
      name !== "latest_signal_after" &&
      !name.startsWith("filter[")
  );
  const signalAfterDates = [
    ...(args.latest_signal_after
      ? [String(args.latest_signal_after).slice(0, 10)]
      : []),
    ...(args.latest_signal_within_days
      ? [addDaysIso(todayIso(), -args.latest_signal_within_days)]
      : [])
  ].sort();
  const signalAfter = signalAfterDates[signalAfterDates.length - 1];
  if (signalAfter) pairs.push(["latest_signal_after", signalAfter]);
  return pairs;
}

/** True when the caller's filters include row filters analytics cannot take. */
export const hasRowFilters = (args: Row): boolean =>
  toV2FilterPairs(args).some(([name]) => name.startsWith("filter["));
