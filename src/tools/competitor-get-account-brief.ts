/**
 * get_account_brief — everything about one account before a call
 * or a sequence, in one call.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import {
  BRIEF_SECTIONS,
  toBriefOrgChart,
  toBriefPerson,
  toBriefSummary,
  toBriefTimeline,
  toLastTouchByPerson,
  type Row
} from "../client/competitor-v2-tasks.js";
import { dataAsOf, toToolOutput } from "./competitor-tasks-shared.js";

// The whole contacts list (a list named alone keeps every field): the profile
// link and the channel flags are read by shape, so no field is named after a
// network here.
const SIGNAL_CONTACT_FIELDS = ["contacts"];

const ACCOUNT_FIELDS = [
  "company_name",
  "company_domain",
  "company_size",
  "company_industry",
  "company_hq_location",
  "account_priority",
  "account_vendor_cycle_stage",
  "account_vendor_cycle_reason",
  "account_vendors",
  "account_icp_fit",
  "account_icp_fit_reason",
  "account_confirmed_vendor",
  "account_confirmed_project",
  "account_evaluating_vendors_confirmed",
  "account_estimated_renewal_date",
  "account_optimal_outreach_date",
  "account_signal_is_historic",
  "account_contact_count",
  "account_claimed_by_email",
  "account_dismissed_date",
  "latest_signal_date",
  "crm_account_url",
  "crm_account_owner_email",
  "crm_is_customer",
  "crm_has_open_opp",
  "outreach_started",
  "outreach_last_date",
  "outreach_summary",
  "outreach_attribution"
];

export const GetAccountBriefSchema = z
  .object({
    account_id: z.string().optional(),
    domain: z.string().optional(),
    name: z.string().optional(),
    sections: z.array(z.enum(BRIEF_SECTIONS)).optional()
  })
  .refine((value) => value.account_id || value.domain || value.name, {
    message: "Send account_id, domain or name"
  });

export type GetAccountBriefInput = z.infer<typeof GetAccountBriefSchema>;

// Second-level labels under a country code (acme.co.uk): not the company.
const GENERIC_SECOND_LEVEL_LABELS = new Set([
  "co",
  "com",
  "org",
  "net",
  "ac",
  "gov",
  "edu"
]);

/**
 * What to search for when a lookup missed: the company part of a domain
 * (app.acme.com and domain:acme.com -> acme), or the name as given ("St.
 * Luke's Health" stays whole).
 */
export function toSuggestionSearchTerm(term: string): string {
  const cleaned = term
    .trim()
    .replace(/^(domain|name):/i, "")
    .replace(/^https?:\/\//i, "")
    .replace(/^www\./i, "")
    .split("/")[0]
    .trim();
  const looksLikeDomain = /^[a-z0-9-]+(\.[a-z0-9-]+)+$/i.test(cleaned);
  if (!looksLikeDomain) return cleaned;
  const labels = cleaned.split(".");
  labels.pop();
  if (
    labels.length > 1 &&
    GENERIC_SECOND_LEVEL_LABELS.has(labels[labels.length - 1].toLowerCase())
  ) {
    labels.pop();
  }
  return labels[labels.length - 1] || cleaned;
}

async function findSuggestions(
  client: LetterboxClient,
  term: string
): Promise<Row[]> {
  const search = toSuggestionSearchTerm(term);
  if (!search) return [];
  const page = await client.getApiV2<Row>("/accounts", [
    ["search", search],
    ["fields", "company_name,company_domain"],
    ["include", ""],
    ["page_size", "5"]
  ]);
  return ((page?.data?.accounts as Row[]) || []).map((account) => ({
    account_id: account.account_id,
    company_name: account.company_name || "",
    company_domain: account.company_domain || ""
  }));
}

export async function handleGetAccountBrief(
  client: LetterboxClient,
  args: GetAccountBriefInput
): Promise<string> {
  const sections = new Set(
    args.sections?.length ? args.sections : BRIEF_SECTIONS
  );
  const wantsSignals = sections.has("timeline") || sections.has("people");
  const accountQuery: QueryPairs = [
    [
      "fields",
      [...ACCOUNT_FIELDS, ...(wantsSignals ? SIGNAL_CONTACT_FIELDS : [])].join(
        ","
      )
    ],
    // contacts is always included: with 0 per account it still returns
    // account_contact_count, which the summary's triggers and why_now use.
    ["include", wantsSignals ? "contacts,contact_info" : "contacts"],
    ["max_contacts_per_account", wantsSignals ? "100" : "0"]
  ];

  const accountResponse = args.account_id
    ? await client.getApiV2<Row>(
        `/accounts/${encodeURIComponent(args.account_id)}`,
        accountQuery,
        { allowNotFound: true }
      )
    : await client.getApiV2<Row>(
        "/accounts/lookup",
        [
          args.domain ? ["domain", args.domain] : ["name", args.name || ""],
          ...accountQuery
        ],
        { allowNotFound: true }
      );
  const account = accountResponse?.data?.account as Row | undefined;
  if (!account?.account_id) {
    return toToolOutput({
      found: false,
      suggestions: await findSuggestions(
        client,
        args.domain || args.name || args.account_id || ""
      )
    });
  }

  const path = `/accounts/${encodeURIComponent(account.account_id)}`;
  const [outreach, opportunities, committee, jobPostings, orgChart] =
    await Promise.all([
      // people reads it too, for each person's last touch.
      sections.has("outreach") ||
      sections.has("timeline") ||
      sections.has("people")
        ? client.getApiV2<Row>(`${path}/outreach`, [
            ["activity_limit", "50"],
            ["include", "contact_info"]
          ])
        : null,
      sections.has("opportunities") || sections.has("timeline")
        ? client.getApiV2<Row>(`${path}/opportunities`)
        : null,
      sections.has("people")
        ? client.getApiV2<Row>(`${path}/buying-committee`, [
            ["include", "contact_info"]
          ])
        : null,
      sections.has("job_postings")
        ? client.getApiV2<Row>(`${path}/job-postings`)
        : null,
      // A failed org chart read costs the chart, never the brief.
      sections.has("org_chart")
        ? client.getApiV2<Row>(`${path}/org-chart`).catch(() => null)
        : null
    ]);
  const outreachData = (outreach?.data || null) as Row | null;
  const opportunityRows = ((opportunities?.data?.opportunities as Row[]) ||
    []) as Row[];

  const brief: Row = {
    found: true,
    account_id: account.account_id,
    company_name: account.company_name || "",
    company_domain: account.company_domain || "",
    company_size: account.company_size || "",
    company_industry: account.company_industry || "",
    company_hq_location: account.company_hq_location || ""
  };
  if (sections.has("summary")) brief.summary = toBriefSummary(account);
  if (sections.has("timeline")) {
    Object.assign(
      brief,
      toBriefTimeline({
        account,
        outreach: outreachData,
        opportunities: opportunityRows
      })
    );
  }
  if (sections.has("people")) {
    const lastTouchByPerson = toLastTouchByPerson(outreachData);
    brief.people = [
      ...((account.contacts as Row[]) || []),
      ...((committee?.data?.buying_committee as Row[]) || [])
    ].map((person) => toBriefPerson(person, Date.now(), lastTouchByPerson));
  }
  if (sections.has("outreach") && outreachData) {
    brief.outreach = {
      outreach_summary: outreachData.outreach_summary || "",
      outreach_attribution: outreachData.outreach_attribution || "",
      outreach_attribution_reason:
        outreachData.outreach_attribution_reason || "",
      outreach_timeline: outreachData.outreach_timeline || {},
      outreach_counts: outreachData.outreach_counts || {},
      contact_activity: outreachData.contact_activity || []
    };
  }
  if (sections.has("opportunities")) brief.opportunities = opportunityRows;
  if (sections.has("job_postings"))
    brief.job_postings = jobPostings?.data || null;
  if (sections.has("org_chart"))
    brief.org_chart = toBriefOrgChart((orgChart?.data || null) as Row | null);
  brief.data_as_of = dataAsOf(accountResponse?.meta);
  return toToolOutput(brief);
}

export const getAccountBriefTool = {
  name: "get_account_brief",
  description:
    "Everything about one account before a call or a sequence: a `summary` (priority, stage, why_now, work_status, ICP fit, confirmed competitor or project with sources), a dated `timeline` (signals, our outreach, replies, meetings, opportunities and, when an ads account is linked, ad exposure: added to the ads list, days shown ads, ad clicks and website visits from ads; oldest first; undated historic relationships listed separately as `pre_existing_relationships`), `people` (contacts with signals and the buying committee, with business contact details `businessEmail` and `businessPhone`, `recommendedAction` and `recommendedChannels`, outreach state and `last_touch_date`), `outreach`, `opportunities`, `job_postings` and `org_chart` (the account's team structure: teams, and every person with signals, on the buying committee or in your CRM, with `manager_id` pointing at their likely manager; reporting lines are inferred from job titles, so present them as likely). Look the account up by account_id, domain or name. An unknown company returns found:false with close matches in `suggestions`.",
  inputSchema: {
    type: "object",
    properties: {
      account_id: { type: "string", description: "e.g. domain:acme.com" },
      domain: {
        type: "string",
        description: "Company domain (preferred over name)."
      },
      name: { type: "string", description: "Company name." },
      sections: {
        type: "array",
        items: { type: "string", enum: [...BRIEF_SECTIONS] },
        description: "Default all."
      }
    },
    required: []
  }
};
