/**
 * find_accounts — flexible filtered search over the v2 accounts
 * list, compact by default.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import {
  V2FilterShape,
  V2_FILTER_JSON_SCHEMA,
  V2_PRESETS,
  toFindFields,
  toFoundAccount,
  toV2FilterPairs,
  type Row
} from "../client/competitor-v2-tasks.js";
import {
  dataAsOf,
  toFieldList,
  toToolOutput
} from "./competitor-tasks-shared.js";

const SORTS = [
  "latest_signal_date",
  "account_priority",
  "crm_latest_opp_created_date",
  "crm_latest_opp_close_date"
] as const;
const INCLUDES = [
  "contacts",
  "buying_committee",
  "job_postings",
  "contact_info"
] as const;

export const FindAccountsSchema = z.object({
  preset: z.enum(V2_PRESETS).optional(),
  sort: z.enum(SORTS).optional(),
  order: z.enum(["asc", "desc"]).optional(),
  fields: z.union([z.string(), z.array(z.string())]).optional(),
  include: z.array(z.enum(INCLUDES)).optional(),
  max_contacts_per_account: z.number().int().min(0).max(100).optional(),
  page_size: z.number().int().min(1).max(100).optional(),
  cursor: z.string().optional(),
  ...V2FilterShape
});

export type FindAccountsInput = z.infer<typeof FindAccountsSchema>;

export async function handleFindAccounts(
  client: LetterboxClient,
  args: FindAccountsInput
): Promise<string> {
  const requested = toFieldList(args.fields);
  const include = args.include || [];
  // Contacts are opt-in: asked for by include or by a contacts.* field.
  const wantsPeople =
    include.includes("contacts") ||
    requested.some((field) => field.startsWith("contacts"));
  const { fields, hidden } = toFindFields(requested, include);
  // Without people, contacts is still included with 0 per account: that is
  // what returns account_contact_count.
  const maxContactsPerAccount =
    args.max_contacts_per_account ?? (wantsPeople ? undefined : 0);
  const shape: QueryPairs = [
    ["fields", fields.join(",")],
    [
      "include",
      (include.includes("contacts") ? include : ["contacts", ...include]).join(
        ","
      )
    ]
  ];
  const query: QueryPairs = args.cursor
    ? [
        ["cursor", args.cursor],
        ...shape,
        // The cursor carries the first call's page size; send one only to change it.
        ...(args.page_size
          ? ([["page_size", String(args.page_size)]] as QueryPairs)
          : [])
      ]
    : [
        ...toV2FilterPairs(args),
        ...(args.preset ? ([["preset", args.preset]] as QueryPairs) : []),
        ...(args.sort ? ([["sort", args.sort]] as QueryPairs) : []),
        ...(args.order ? ([["order", args.order]] as QueryPairs) : []),
        ...(maxContactsPerAccount !== undefined
          ? ([
              ["max_contacts_per_account", String(maxContactsPerAccount)]
            ] as QueryPairs)
          : []),
        ...shape,
        ["page_size", String(args.page_size || 25)]
      ];
  const page = await client.getApiV2<Row>("/accounts", query);
  return toToolOutput({
    accounts: ((page?.data?.accounts as Row[]) || []).map((account) =>
      toFoundAccount(account, hidden)
    ),
    pagination: {
      has_more: Boolean(page?.pagination?.has_more),
      next_cursor: page?.pagination?.next_cursor || null
    },
    data_as_of: dataAsOf(page?.meta)
  });
}

export const findAccountsTool = {
  name: "find_accounts",
  description:
    'Search the competitor accounts table with any filter and get compact rows (company, priority, stage, competitors, latest signal, owner, contact count, `work_status`). Use it when you know what you want ("High priority accounts on HubSpot in the US", "accounts owned by alex@"); use prioritize_accounts for "who to contact today". Filters use the API\'s field names and values (describe_fields lists this workspace\'s competitors, stages, owners and custom fields); `filter` reaches any account key. `fields` picks columns (contacts.contact_name etc. add people). Page with `cursor` from pagination.next_cursor.',
  inputSchema: {
    type: "object",
    properties: {
      preset: {
        type: "string",
        enum: [...V2_PRESETS],
        description:
          "A saved list, e.g. sell_now, customers_at_risk, advertising_list."
      },
      sort: {
        type: "string",
        enum: [...SORTS],
        description: "Default latest_signal_date."
      },
      order: { type: "string", enum: ["asc", "desc"] },
      fields: {
        oneOf: [
          { type: "string" },
          { type: "array", items: { type: "string" } }
        ],
        description: "Account fields to return; omit for the compact default."
      },
      include: {
        type: "array",
        items: { type: "string", enum: [...INCLUDES] }
      },
      max_contacts_per_account: {
        type: "number",
        description: "0-100, with contacts."
      },
      page_size: { type: "number", description: "1-100. Default 25." },
      cursor: {
        type: "string",
        description: "pagination.next_cursor from the last call."
      },
      ...V2_FILTER_JSON_SCHEMA
    },
    required: []
  }
};
