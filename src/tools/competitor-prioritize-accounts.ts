/**
 * prioritize_accounts — who to reach out to (or advertise to)
 * today, ranked, with the reasoning done on the server.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import {
  BEING_WORKED_DEFAULT_DAYS,
  RECENTLY_LOST_DEFAULT_DAYS,
  V2FilterShape,
  V2_FILTER_JSON_SCHEMA,
  addDaysIso,
  prioritizeAccounts,
  todayIso,
  toV2FilterPairs,
  type PrioritizeGoal,
  type Row
} from "../client/competitor-v2-tasks.js";
import {
  dataAsOf,
  readAccountPages,
  toToolOutput
} from "./competitor-tasks-shared.js";

// Candidates read per query: three cached pages of the best-priority accounts.
export const PRIORITIZE_CANDIDATE_ROWS = 300;

export const PRIORITIZE_ACCOUNT_FIELDS = [
  "company_name",
  "company_domain",
  "account_priority",
  "account_competitor_cycle_stage",
  "account_competitors",
  "account_icp_fit",
  "account_confirmed_competitor",
  "account_confirmed_project",
  "account_evaluating_vendors_confirmed",
  "account_estimated_renewal_date",
  "account_optimal_outreach_date",
  "account_signal_is_historic",
  "account_found_date",
  "account_contact_count",
  "account_claimed_by_email",
  "account_dismissed_date",
  "latest_signal_date",
  "crm_account_owner_email",
  "crm_account_url",
  "crm_is_customer",
  "crm_has_open_opp",
  "crm_latest_opp_stage",
  "crm_latest_opp_close_date",
  "outreach_started",
  "outreach_last_date"
];

export const PrioritizeAccountsSchema = z.object({
  goal: z.enum(["outreach", "advertising", "nurture"]).optional(),
  limit: z.number().int().min(1).max(50).optional(),
  people_per_account: z.number().int().min(0).max(3).optional(),
  since: z.string().optional(),
  owner_email: z.string().optional(),
  include_unowned: z.boolean().optional(),
  include_excluded: z.boolean().optional(),
  being_worked_days: z.number().int().min(0).max(365).optional(),
  recently_lost_days: z.number().int().min(0).max(730).optional(),
  ...V2FilterShape
});

export type PrioritizeAccountsInput = z.infer<typeof PrioritizeAccountsSchema>;

/**
 * The candidate reads for one call. Exclusions the API can apply (customers,
 * historic-only for outreach) go to the server so the candidate cap is spent
 * on accounts that can rank. owner_email and `since` are each an OR of
 * conditions the API cannot express in one query, so each branch is its own
 * read and the rows are merged by account_id.
 */
export function toCandidateQueries(
  args: PrioritizeAccountsInput,
  goal: PrioritizeGoal,
  nowMs = Date.now()
): QueryPairs[] {
  const base = toV2FilterPairs(args);
  const hasPriority = base.some(([name]) => name === "account_priority");
  if (!hasPriority) {
    if (goal === "nurture") base.push(["account_priority", "Nurture"]);
    if (goal === "outreach") {
      ["High", "Medium", "Low"].forEach((priority) =>
        base.push(["account_priority", priority])
      );
    }
  }
  if (goal === "advertising") base.push(["preset", "advertising_list"]);
  // Every goal leaves customers out.
  if (args.crm_is_customer === undefined)
    base.push(["crm_is_customer", "false"]);
  const callerFilterKeys = Object.keys((args.filter || {}) as Row);
  if (
    goal === "outreach" &&
    !callerFilterKeys.includes("account_signal_is_historic")
  ) {
    base.push(["filter[account_signal_is_historic]", "false"]);
  }
  base.push(["sort", "account_priority"], ["order", "desc"]);

  const owner = args.owner_email;
  const ownerBranches: QueryPairs[] = owner
    ? [
        [["crm_account_owner_email", owner]],
        // contains ignores case on the server; exclusionReason still checks the
        // claim is exactly this owner.
        [["filter[account_claimed_by_email][contains]", owner]],
        ...(args.include_unowned
          ? [
              [
                ["filter[crm_account_owner_email][exists]", "false"]
              ] as QueryPairs
            ]
          : [])
      ]
    : [[]];
  const sinceBranches: QueryPairs[] = args.since
    ? [
        [["filter[latest_signal_date][gte]", args.since]],
        [["filter[account_found_date][gte]", args.since]],
        [
          ["filter[account_optimal_outreach_date][gte]", args.since],
          [
            "filter[account_optimal_outreach_date][lte]",
            addDaysIso(todayIso(nowMs), 7)
          ]
        ]
      ]
    : [[]];
  return ownerBranches.flatMap((ownerBranch) =>
    sinceBranches.map((sinceBranch) => [
      ...base,
      ...ownerBranch,
      ...sinceBranch
    ])
  );
}

export async function handlePrioritizeAccounts(
  client: LetterboxClient,
  args: PrioritizeAccountsInput
): Promise<string> {
  const goal = (args.goal || "outreach") as PrioritizeGoal;
  const people = goal !== "advertising";
  const reads = await Promise.all(
    toCandidateQueries(args, goal).map((query) =>
      readAccountPages(
        client,
        // contacts with 0 per account still returns account_contact_count.
        [...query, ["max_contacts_per_account", people ? "3" : "0"]],
        {
          maxRows: PRIORITIZE_CANDIDATE_ROWS,
          // A list named alone keeps every field in it: the profile link and
          // the channel flags are read by shape, so no field is named after a
          // network here.
          fields: [
            ...PRIORITIZE_ACCOUNT_FIELDS,
            ...(people ? ["contacts", "buying_committee"] : [])
          ],
          include: people
            ? ["contacts", "buying_committee", "contact_info"]
            : ["contacts"]
        }
      )
    )
  );
  const candidateRows = [
    ...new Map(
      reads
        .flatMap((read) => read.rows)
        .map((row) => [row.account_id, row] as const)
    ).values()
  ];
  const candidatesCapped = reads.some((read) => read.has_more);

  const result = prioritizeAccounts(candidateRows, {
    goal,
    limit: args.limit || 10,
    peoplePerAccount: args.people_per_account ?? 2,
    since: args.since,
    ownerEmail: args.owner_email,
    includeUnowned: args.include_unowned,
    includeExcluded: args.include_excluded,
    beingWorkedDays: args.being_worked_days ?? BEING_WORKED_DEFAULT_DAYS,
    recentlyLostDays: args.recently_lost_days ?? RECENTLY_LOST_DEFAULT_DAYS
  });

  return toToolOutput({
    ...result,
    candidates_capped: candidatesCapped,
    ...(candidatesCapped
      ? {
          notes: [
            `More accounts matched than the ${PRIORITIZE_CANDIDATE_ROWS} highest-priority ones read per query, so lower-priority accounts were not ranked and excluded_counts cover only the accounts read. Narrow with filters (account_priority, owner_email, since) to rank the rest.`
          ]
        }
      : {}),
    data_as_of: dataAsOf(reads[0]?.meta || {})
  });
}

export const prioritizeAccountsTool = {
  name: "prioritize_accounts",
  description:
    'Who to reach out to today, ranked, each with a `why_now`, its `triggers` and up to `people_per_account` (default 2, max 3) `people` (signal contacts first, with `what_they_did` and `recommendedChannels`). Use it for "who should I call". goal=nurture ranks Nurture accounts. goal=advertising ranks an ad audience (no people) from the Advertising list, which leaves out High priority and open or won deals. Customers (and, for outreach, historic-only accounts) are never read. For outreach, accounts being worked (open opportunity or outreach in the last being_worked_days, default 14), lost in the last recently_lost_days (default 60), dismissed or claimed by someone else are counted in `excluded_counts`. `since` keeps accounts with a new signal, newly found or at their optimal outreach date since then. `owner_email` keeps accounts the rep owns in the CRM or claimed. `recommendations_present: false`: no returned person has a channel recommendation (not proof there is no plan). `candidates_capped`: not every match was read (see `notes`). Repeat why_now and the counts as given.',
  inputSchema: {
    type: "object",
    properties: {
      goal: {
        type: "string",
        enum: ["outreach", "advertising", "nurture"],
        description: "Default outreach."
      },
      limit: {
        type: "number",
        description: "Accounts to return, 1-50. Default 10."
      },
      people_per_account: {
        type: "number",
        description: "People per account, 0-3. Default 2."
      },
      since: {
        type: "string",
        description: "YYYY-MM-DD. Only accounts that changed since then."
      },
      owner_email: {
        type: "string",
        description: "Only this rep's accounts (CRM owner or Letterdrop claim)."
      },
      include_unowned: {
        type: "boolean",
        description: "With owner_email: also accounts with no owner."
      },
      include_excluded: {
        type: "boolean",
        description: "Also list each left-out account and why."
      },
      being_worked_days: {
        type: "number",
        description: "Outreach this recent counts as being worked. Default 14."
      },
      recently_lost_days: {
        type: "number",
        description: "A loss this recent leaves the account out. Default 60."
      },
      ...V2_FILTER_JSON_SCHEMA
    },
    required: []
  }
};
