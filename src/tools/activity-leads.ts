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

const ACTIVITY_TYPES = [
  "like",
  "comment",
  "profile_view",
  "follower",
  "organization_follower",
  "connection_accepted",
  // Aliases the extended server accepted.
  "liked_ads",
  "followed_company"
] as const;

/** An activity type as the API's engagement_type names it. */
export const ENGAGEMENT_TYPE_OF: Record<
  (typeof ACTIVITY_TYPES)[number],
  string
> = {
  like: "like",
  liked_ads: "like",
  comment: "comment",
  profile_view: "profile_view",
  follower: "follow",
  organization_follower: "company_follow",
  followed_company: "company_follow",
  connection_accepted: "connection_accepted"
};

const stringList = z.array(z.string().min(1)).optional();

export const ActivityLeadsSchema = z.object({
  start_date: z
    .string()
    .optional()
    .describe("Only activity on or after this date (YYYY-MM-DD)"),
  end_date: z
    .string()
    .optional()
    .describe("Only activity on or before this date (YYYY-MM-DD)"),
  activity_types: z.array(z.enum(ACTIVITY_TYPES)).optional(),
  job_titles: stringList.describe("Only people whose job title matches"),
  seniorities: stringList.describe("Only people at these seniorities"),
  industries: stringList.describe(
    "Only people at companies in these industries"
  ),
  locations: stringList.describe("Only people in these countries"),
  hq_locations: stringList.describe("Only companies headquartered here"),
  company_sizes: stringList.describe("Only companies of these sizes"),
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
    .describe("pagination.next_cursor from the previous call")
});

export type ActivityLeadsInput = z.infer<typeof ActivityLeadsSchema>;

export function toEngagementsQuery(args: ActivityLeadsInput): QueryPairs {
  const query: QueryPairs = [];
  const add = (name: string, values: string[] = []) =>
    values.forEach((value) => query.push([name, value]));
  if (args.start_date) query.push(["start_date", args.start_date]);
  if (args.end_date) query.push(["end_date", args.end_date]);
  add("engagement_type", [
    ...new Set(
      (args.activity_types || []).map((type) => ENGAGEMENT_TYPE_OF[type])
    )
  ]);
  add("contact_job_titles", args.job_titles);
  add("contact_seniorities", args.seniorities);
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
      post_url: published.post_url ?? null,
      comment_text: published.comment_text ?? null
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
    "People showing activity on your own team's content and profiles (your people and your company pages), newest first. This is activity toward your team, not a competitor signal. Each row has the person (business details only), their company, engagement_type and engagement_date; engaged_with_name and post_url say which of your people or pages and which piece of content it was, and comment_text carries the text the person wrote, when there is one. Omit activity_types for every type; activity_types ['connection_accepted'] with start_date/end_date lists the accepted invitations in a window. Page with cursor; pagination.total is the full count.",
  inputSchema: {
    type: "object",
    properties: {
      start_date: {
        type: "string",
        description: "Only activity on or after this date (YYYY-MM-DD)"
      },
      end_date: {
        type: "string",
        description: "Only activity on or before this date (YYYY-MM-DD)"
      },
      activity_types: {
        type: "array",
        items: { type: "string", enum: [...ACTIVITY_TYPES] },
        description:
          "Activity type codes, as the API names them. liked_ads and followed_company are older aliases of like and organization_follower."
      },
      job_titles: {
        type: "array",
        items: { type: "string" },
        description: "Only people whose job title matches"
      },
      seniorities: {
        type: "array",
        items: { type: "string" },
        description: "Only people at these seniorities"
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
        description: "Only companies of these sizes, e.g. 51-200"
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
