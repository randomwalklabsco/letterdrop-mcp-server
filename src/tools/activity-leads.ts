/**
 * get_activity_leads — people active on the workspace's own team members' and
 * company pages' content and profiles, over GET /api/v2/engagements.
 *
 * The tool keeps the extended server's name and arguments (activity_types,
 * job_titles, …) so agents built on it keep working; the API speaks the v2
 * vocabulary (engagement_type, contact_job_titles, …).
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import { toPublishedRecord } from "../client/business-contact.js";

/**
 * The activity types the tool lists. Each maps to an engagement_type the API
 * filters on (see ENGAGEMENT_TYPE_OF).
 */
const LISTED_ACTIVITY_TYPES = [
  "reaction",
  "reply",
  "profile_view",
  "audience_growth",
  "page_activity",
  "network_activity"
] as const;

const ACTIVITY_TYPES = [
  ...LISTED_ACTIVITY_TYPES,
  // Older names, still accepted so existing callers keep working.
  "like",
  "comment",
  "follower",
  "organization_follower",
  "connection_accepted",
  "follow",
  "company_follow",
  "liked_ads",
  "followed_company"
] as const;

/** An activity type as the API's engagement_type names it. */
export const ENGAGEMENT_TYPE_OF: Record<
  (typeof ACTIVITY_TYPES)[number],
  string
> = {
  reaction: "like",
  reply: "comment",
  profile_view: "profile_view",
  audience_growth: "follow",
  page_activity: "company_follow",
  network_activity: "connection_accepted",
  like: "like",
  liked_ads: "like",
  comment: "comment",
  follower: "follow",
  follow: "follow",
  organization_follower: "company_follow",
  company_follow: "company_follow",
  followed_company: "company_follow",
  connection_accepted: "connection_accepted"
};

const stringList = z.array(z.string().min(1)).optional();

/** The seniorities the API filters on. */
export const SENIORITY_VALUES = [
  "Individual Contributor",
  "Manager",
  "Director",
  "Vice President",
  "CXO",
  "Owner / Partner"
] as const;

const SENIORITY_BY_LOWERCASE: Record<string, string> = {
  ...Object.fromEntries(
    SENIORITY_VALUES.map((value) => [value.toLowerCase(), value])
  ),
  "owner/partner": "Owner / Partner",
  "owner partner": "Owner / Partner"
};

/** The company size buckets the API filters on. */
export const COMPANY_SIZE_VALUES = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1001-5000",
  "5001-10000",
  "10001+"
] as const;

const uniqueIgnoringCase = (values: string[]) => {
  const seen = new Set<string>();
  return values.filter((value) => {
    const key = value.toLowerCase();
    if (!value || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
};

/**
 * As the extended server did: a seniority the API knows is a seniority
 * (any case); anything else ("VP", "C-Level") is matched as a job title.
 */
export function splitSenioritiesAndJobTitles(
  seniorities: string[] = [],
  jobTitles: string[] = []
): { seniorities: string[]; jobTitles: string[] } {
  const known: string[] = [];
  const asJobTitles: string[] = [];
  seniorities.forEach((value) => {
    const trimmed = value.trim();
    if (!trimmed) return;
    const seniority = SENIORITY_BY_LOWERCASE[trimmed.toLowerCase()];
    if (seniority) known.push(seniority);
    else asJobTitles.push(trimmed);
  });
  return {
    seniorities: uniqueIgnoringCase(known),
    jobTitles: uniqueIgnoringCase(
      [...jobTitles, ...asJobTitles].map((title) => title.trim())
    )
  };
}

/**
 * end_date covers the whole day: a bare YYYY-MM-DD is sent as that day's last
 * millisecond (UTC), so the end day's activity is included.
 */
export function toInclusiveEndDate(endDate: string): string {
  return /^\d{4}-\d{2}-\d{2}$/.test(endDate.trim())
    ? `${endDate.trim()}T23:59:59.999Z`
    : endDate;
}

export const ActivityLeadsSchema = z.object({
  start_date: z
    .string()
    .optional()
    .describe("Only activity on or after this date (YYYY-MM-DD)"),
  end_date: z
    .string()
    .optional()
    .describe(
      "Only activity on or before this date (YYYY-MM-DD), the whole day included"
    ),
  activity_types: z.array(z.enum(ACTIVITY_TYPES)).optional(),
  job_titles: stringList.describe("Only people whose job title matches"),
  seniorities: stringList.describe(
    `Only people at these seniorities: ${SENIORITY_VALUES.join(", ")}. Any other value is matched as a job title.`
  ),
  industries: stringList.describe(
    "Only people at companies in these industries"
  ),
  locations: stringList.describe("Only people in these countries"),
  hq_locations: stringList.describe("Only companies headquartered here"),
  company_sizes: stringList.describe(
    `Only companies of these sizes: ${COMPANY_SIZE_VALUES.join(", ")}`
  ),
  limit: z
    .number()
    .int()
    .min(1)
    .max(500)
    .optional()
    .describe("Rows per page, 1-500. Default 50."),
  cursor: z
    .string()
    .optional()
    .describe("pagination.next_cursor from the previous call"),
  // The extended server's arguments, kept only to refuse them with a pointer
  // to what replaced them: dropping them silently would repeat page 1, or
  // read another workspace than the one asked for.
  offset: z.unknown().optional(),
  publication_id: z.unknown().optional()
});

export type ActivityLeadsInput = z.infer<typeof ActivityLeadsSchema>;

function isAbsentOrDefault(value: unknown, defaults: unknown[] = []): boolean {
  if (value === undefined || value === null) return true;
  if (typeof value === "string" && value.trim() === "") return true;
  return defaults.includes(typeof value === "string" ? value.trim() : value);
}

export function toEngagementsQuery(args: ActivityLeadsInput): QueryPairs {
  // The extended server's defaults (offset 0, no publication_id) read page 1
  // of the active workspace, which is what this does, so they are accepted.
  if (!isAbsentOrDefault(args.offset, [0, "0"])) {
    throw new Error(
      "offset is no longer supported: page with cursor, passing pagination.next_cursor from the previous call."
    );
  }
  if (!isAbsentOrDefault(args.publication_id)) {
    throw new Error(
      "publication_id is no longer supported: this reads the active workspace. Call list_workspaces, then set_active_workspace to read another."
    );
  }
  const query: QueryPairs = [];
  const add = (name: string, values: string[] = []) =>
    values.forEach((value) => query.push([name, value]));
  const { seniorities, jobTitles } = splitSenioritiesAndJobTitles(
    args.seniorities,
    args.job_titles
  );
  if (args.start_date) query.push(["start_date", args.start_date]);
  if (args.end_date) {
    query.push(["end_date", toInclusiveEndDate(args.end_date)]);
  }
  add("engagement_type", [
    ...new Set(
      (args.activity_types || []).map((type) => ENGAGEMENT_TYPE_OF[type])
    )
  ]);
  add("contact_job_titles", jobTitles);
  add("contact_seniorities", seniorities);
  add("company_industries", args.industries);
  add("contact_countries", args.locations);
  add("company_hq_countries", args.hq_locations);
  add("company_sizes", args.company_sizes);
  if (args.limit) query.push(["page_size", String(args.limit)]);
  if (args.cursor) query.push(["cursor", args.cursor]);
  return query;
}

export async function handleActivityLeads(
  client: LetterboxClient,
  args: ActivityLeadsInput
): Promise<string> {
  const result = await client.listEngagements(toEngagementsQuery(args));
  const leads = result.engagements.map((row) => {
    const published = toPublishedRecord(row);
    return {
      engagement_type: published.engagement_type ?? "",
      engagement_date: published.engagement_date ?? null,
      contact_name: published.contact_name ?? "",
      contact_job_title: published.contact_job_title ?? "",
      contact_seniority: published.contact_seniority ?? "",
      contact_country: published.contact_country ?? "",
      contact_region: published.contact_region ?? "",
      contact_profile_url: published.contact_profile_url ?? "",
      company_name: published.company_name ?? "",
      company_domain: published.company_domain ?? "",
      company_industry: published.company_industry ?? "",
      company_size: published.company_size ?? "",
      company_hq_country: published.company_hq_country ?? "",
      engaged_with_name: published.engaged_with_name ?? "",
      // The API may name these activity_url / activity_text; pass through
      // whichever names it sent.
      ...("activity_url" in published
        ? { activity_url: published.activity_url ?? null }
        : { post_url: published.post_url ?? null }),
      ...("activity_text" in published
        ? { activity_text: published.activity_text ?? null }
        : { comment_text: published.comment_text ?? null })
    };
  });
  return JSON.stringify(
    {
      leads,
      pagination: {
        total: result.pagination.total ?? null,
        has_more: Boolean(result.pagination.has_more),
        next_cursor: result.pagination.next_cursor || null
      }
    },
    null,
    2
  );
}

export const activityLeadsTool = {
  name: "get_activity_leads",
  description:
    "People showing activity on your own team's content and profiles (your people and your company pages), newest first. This is activity toward your team, not a competitor signal. Each row has the person (business details only), their company, engagement_type and engagement_date; engaged_with_name says which of your people or pages it was, the URL field links the piece of content, and the text field carries what the person wrote, when there is any. Omit activity_types for every type; activity_types ['network_activity'] with start_date/end_date lists new network activity in a window. Page with cursor (pagination.next_cursor; there is no offset); pagination.total is the full count.",
  inputSchema: {
    type: "object",
    properties: {
      start_date: {
        type: "string",
        description: "Only activity on or after this date (YYYY-MM-DD)"
      },
      end_date: {
        type: "string",
        description:
          "Only activity on or before this date (YYYY-MM-DD), the whole day included"
      },
      activity_types: {
        type: "array",
        items: { type: "string", enum: [...LISTED_ACTIVITY_TYPES] },
        description:
          "Activity types: reaction, reply, profile_view, audience_growth (people starting to track one of your people), page_activity (the same for your company pages) and network_activity. Omit for every type."
      },
      job_titles: {
        type: "array",
        items: { type: "string" },
        description: "Only people whose job title matches"
      },
      seniorities: {
        type: "array",
        items: { type: "string" },
        description: `Only people at these seniorities: ${SENIORITY_VALUES.join(", ")} (any case). Any other value, e.g. VP, is matched as a job title. People with no known seniority are kept.`
      },
      industries: {
        type: "array",
        items: { type: "string" },
        description: "Only people at companies in these industries"
      },
      locations: {
        type: "array",
        items: { type: "string" },
        description: "Only people in these countries"
      },
      hq_locations: {
        type: "array",
        items: { type: "string" },
        description: "Only companies headquartered here"
      },
      company_sizes: {
        type: "array",
        items: { type: "string" },
        description: `Only companies of these employee sizes: ${COMPANY_SIZE_VALUES.join(", ")}`
      },
      limit: {
        type: "number",
        description: "Rows per page, 1-500. Default 50."
      },
      cursor: {
        type: "string",
        description: "pagination.next_cursor from the previous call"
      }
    },
    required: []
  }
};
