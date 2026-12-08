/**
 * whats_changed — what happened across the flagged accounts in a
 * window: new accounts and signals, outreach, replies, meetings, opportunities.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import {
  CHANGE_FIELDS,
  CHANGE_GROUPS,
  CHANGE_GROUP_DATE_FIELD,
  V2FilterShape,
  V2_FILTER_JSON_SCHEMA,
  WHATS_CHANGED_GROUP_CAP,
  todayIso,
  toChangeGroupConditions,
  toChangeItems,
  toLatestReplyInWindow,
  toV2FilterPairs,
  type ChangeGroup,
  type Row
} from "../client/competitor-v2-tasks.js";
import {
  dataAsOf,
  hasRowFilters,
  readAccountPages,
  toAnalyticsFilterPairs,
  toToolOutput
} from "./competitor-tasks-shared.js";

// Rows read per group: the items are the newest of these.
const ROWS_PER_QUERY = 200;
// Accounts whose reply dates are checked for the replies items (one
// /outreach read each). A cold read costs a compute point and the group
// reads already spend most of the workspace's 20 per minute, so the checks
// stay within what is left. The replies count comes from /analytics/outreach.
const REPLY_CHECKS = 10;
const REPLY_CHECK_CONCURRENCY = 5;

// The read's sort, where the API has one on the group's own date.
const GROUP_SORT: Partial<Record<ChangeGroup, string>> = {
  opportunities_created: "crm_latest_opp_created_date",
  closed_won: "crm_latest_opp_close_date",
  closed_lost: "crm_latest_opp_close_date"
};

export const WhatsChangedSchema = z.object({
  since: z.string(),
  until: z.string().optional(),
  owner_email: z.string().optional(),
  ...V2FilterShape
});

export type WhatsChangedInput = z.infer<typeof WhatsChangedSchema>;

/**
 * The replies candidates (anyone replied, outreach in the window) dated by
 * their own reply: each account's /outreach gives every contact's last reply.
 */
async function withReplyDates(
  client: LetterboxClient,
  rows: Row[],
  since: string,
  until: string
): Promise<{ checked: Row[]; stoppedEarly: boolean }> {
  const checked: Row[] = [];
  for (let index = 0; index < rows.length; index += REPLY_CHECK_CONCURRENCY) {
    const batch = rows.slice(index, index + REPLY_CHECK_CONCURRENCY);
    const outreachReads = await Promise.allSettled(
      batch.map((row) =>
        client.getApiV2<Row>(
          `/accounts/${encodeURIComponent(row.account_id)}/outreach`,
          [["fields", "contact_activity"]],
          { allowNotFound: true }
        )
      )
    );
    // A failed read (rate limit, 5xx) stops the checks; the other groups and
    // the replies already dated still come back.
    let failed = false;
    batch.forEach((row, batchIndex) => {
      const outreachRead = outreachReads[batchIndex];
      if (outreachRead.status === "rejected") {
        failed = true;
        return;
      }
      checked.push({
        ...row,
        ...toLatestReplyInWindow(
          (outreachRead.value?.data || null) as Row | null,
          since,
          until
        )
      });
    });
    if (failed) return { checked, stoppedEarly: true };
  }
  return { checked, stoppedEarly: false };
}

/**
 * Accounts that replied in the window, from /analytics/outreach
 * (replied_count). Null when the read fails, so the caller can fall back to
 * the dated items.
 */
async function readRepliedCount(
  client: LetterboxClient,
  args: WhatsChangedInput,
  since: string,
  until: string
): Promise<number | null> {
  const analyticsArgs = args.owner_email
    ? {
        ...args,
        crm_account_owner_email: [
          ...(Array.isArray(args.crm_account_owner_email)
            ? args.crm_account_owner_email
            : args.crm_account_owner_email
              ? [args.crm_account_owner_email]
              : []),
          args.owner_email
        ]
      }
    : args;
  try {
    const response = await client.getApiV2<Row>("/analytics/outreach", [
      ...toAnalyticsFilterPairs(analyticsArgs),
      ["start_date", since],
      ["end_date", until],
      ["fields", "replied_count"]
    ]);
    const repliedCount = response?.data?.replied_count;
    return typeof repliedCount === "number" ? repliedCount : null;
  } catch {
    return null;
  }
}

export async function handleWhatsChanged(
  client: LetterboxClient,
  args: WhatsChangedInput
): Promise<string> {
  const since = args.since.slice(0, 10);
  const until = (args.until || todayIso()).slice(0, 10);
  const base = toV2FilterPairs(args);
  if (args.owner_email)
    base.push(["crm_account_owner_email", args.owner_email]);

  // One read per group, narrowed on the server so its total is the count.
  const repliedCountRead = readRepliedCount(client, args, since, until);
  const reads = await Promise.all(
    CHANGE_GROUPS.map((group) => {
      const field = CHANGE_GROUP_DATE_FIELD[group];
      const sort = GROUP_SORT[group];
      // The replies read is not windowed on the server: outreach_last_date is
      // the latest outbound touch, so a reply in the window can follow
      // outbound from before it. It only supplies the items, each dated by its
      // own /outreach read below; the count is /analytics/outreach's.
      const window: QueryPairs =
        group === "replies"
          ? []
          : [
              [`filter[${field}][gte]`, since],
              [`filter[${field}][lte]`, until]
            ];
      const query: QueryPairs = [
        ...base,
        ...window,
        ...toChangeGroupConditions(group, since),
        ...(sort
          ? ([
              ["sort", sort],
              ["order", "desc"]
            ] as QueryPairs)
          : [])
      ];
      return readAccountPages(client, query, {
        maxRows: group === "replies" ? REPLY_CHECKS : ROWS_PER_QUERY,
        fields: CHANGE_FIELDS
      });
    })
  );

  const repliedCount = await repliedCountRead;
  const groups: Row = {};
  const notes = [
    "Each account counts once per group, by its latest outreach and latest opportunity."
  ];
  for (const [index, group] of CHANGE_GROUPS.entries()) {
    const pages = reads[index];
    if (group === "replies") {
      const { checked, stoppedEarly } = await withReplyDates(
        client,
        pages.rows,
        since,
        until
      );
      const items = toChangeItems(group, checked, since, until);
      const partial =
        pages.has_more || stoppedEarly || checked.length < pages.total;
      const shownItems = items.slice(0, WHATS_CHANGED_GROUP_CAP);
      if (repliedCount === null) {
        groups[group] = {
          count: items.length,
          count_is_lower_bound: true,
          more: items.length > WHATS_CHANGED_GROUP_CAP || partial,
          items: shownItems
        };
        notes.push(
          `The replies count could not be read, so it counts only the ${checked.length} of ${pages.total} accounts with any reply whose reply dates were checked; it is a lower bound.`
        );
        continue;
      }
      groups[group] = {
        count: repliedCount,
        more: repliedCount > shownItems.length,
        items: shownItems
      };
      notes.push(
        `replies items come from the reply dates of ${checked.length} of ${pages.total} accounts with any reply, so they may not list every account in the count.`
      );
      if (hasRowFilters(args)) {
        notes.push(
          "The replies count ignores `filter` conditions (account_viewed_ads: false and crm_has_opp: true are sent as such): the analytics read behind it takes only the dedicated filters."
        );
      }
      continue;
    }
    const items = toChangeItems(group, pages.rows, since, until);
    groups[group] = {
      count: pages.total,
      more: pages.total > WHATS_CHANGED_GROUP_CAP,
      items: items.slice(0, WHATS_CHANGED_GROUP_CAP)
    };
    if (pages.has_more && !GROUP_SORT[group]) {
      notes.push(
        `${group} has more than ${ROWS_PER_QUERY} accounts; its items are the newest of the ${ROWS_PER_QUERY} read, not necessarily the newest overall.`
      );
    }
  }

  return toToolOutput({
    period: { since, until },
    ...groups,
    notes,
    data_as_of: dataAsOf(reads[0]?.meta || {})
  });
}

export const whatsChangedTool = {
  name: "whats_changed",
  description:
    'What happened with the flagged accounts between `since` and `until` (default today): new_accounts (first flagged), new_signals on existing accounts, outreach_started, replies, meetings_booked, opportunities_created, closed_won and closed_lost (with amount and outreach_attribution). Each group has a count (every matching account), up to 25 items (account_id, company_name, date, one-line summary; replies also carry outreach_reply_classification and are dated by the reply itself; the replies count is every account that replied in the window, while its items come from up to 10 accounts checked) and a `more` flag. Use it for "what happened with the accounts we flagged", weekly reviews and daily briefs; narrow with owner_email or any filter. For one account\'s full history use get_account_brief.',
  inputSchema: {
    type: "object",
    properties: {
      since: { type: "string", description: "YYYY-MM-DD, required." },
      until: { type: "string", description: "YYYY-MM-DD. Default today." },
      owner_email: {
        type: "string",
        description: "Only this CRM account owner's accounts."
      },
      ...V2_FILTER_JSON_SCHEMA
    },
    required: ["since"]
  }
};
