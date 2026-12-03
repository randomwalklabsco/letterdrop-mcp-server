/**
 * get_target_account_job_changes — people who recently joined or were
 * promoted at a target account, over GET /api/v2/target-accounts/job-changes.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import { toPublishedRecord } from "../client/business-contact.js";

const CHANGE_TYPES = ["new_hire", "promotion", "unknown"] as const;

export const TargetAccountJobChangesSchema = z.object({
  since: z
    .string()
    .optional()
    .describe("Only job changes first seen at or after this date (YYYY-MM-DD)"),
  until: z
    .string()
    .optional()
    .describe("Only job changes first seen before this date (YYYY-MM-DD)"),
  company_domain: z
    .string()
    .optional()
    .describe("Only job changes into this target account, by domain"),
  change_type: z
    .enum(CHANGE_TYPES)
    .optional()
    .describe("new_hire, promotion or unknown"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Rows per page, 1-100. Default 25."),
  cursor: z
    .string()
    .optional()
    .describe("pagination.next_cursor from the previous call")
});

export type TargetAccountJobChangesInput = z.infer<
  typeof TargetAccountJobChangesSchema
>;

export function toJobChangesQuery(
  args: TargetAccountJobChangesInput
): QueryPairs {
  const query: QueryPairs = [];
  if (args.since) query.push(["since", args.since]);
  if (args.until) query.push(["until", args.until]);
  if (args.company_domain) query.push(["company_domain", args.company_domain]);
  if (args.change_type) query.push(["change_type", args.change_type]);
  if (args.limit) query.push(["page_size", String(args.limit)]);
  if (args.cursor) query.push(["cursor", args.cursor]);
  return query;
}

export async function handleTargetAccountJobChanges(
  client: LetterboxClient,
  args: TargetAccountJobChangesInput
): Promise<string> {
  const result = await client.getTargetAccountJobChanges(
    toJobChangesQuery(args)
  );
  const jobChanges = result.job_changes.map((row) => {
    const published = toPublishedRecord(row);
    return {
      id: published.id ?? "",
      contact_name: published.contact_name ?? "",
      contact_job_title: published.contact_job_title ?? "",
      contact_profile_url: published.contact_profile_url ?? "",
      company_name: published.company_name ?? "",
      company_domain: published.company_domain ?? "",
      company_page_url: published.company_page_url ?? "",
      target_account_id: published.target_account_id ?? null,
      change_type: published.change_type ?? "unknown",
      started_role_on: published.started_role_on ?? null,
      first_seen_at: published.first_seen_at ?? null,
      last_seen_at: published.last_seen_at ?? null
    };
  });
  return JSON.stringify(
    {
      job_changes: jobChanges,
      pagination: {
        has_more: Boolean(result.pagination.has_more),
        next_cursor: result.pagination.next_cursor || null
      }
    },
    null,
    2
  );
}

export const targetAccountJobChangesTool = {
  name: "get_target_account_job_changes",
  description:
    "People who recently joined (change_type new_hire) or were promoted at (promotion) one of the workspace's target accounts and match its buying committee, newest first. Collected daily once job-change tracking is turned on under Target Accounts; empty until then. Each row has the person, their new title, the company and target_account_id, when they started the role, and first_seen_at/last_seen_at. Page with cursor.",
  inputSchema: {
    type: "object",
    properties: {
      since: {
        type: "string",
        description:
          "Only job changes first seen at or after this date (YYYY-MM-DD)"
      },
      until: {
        type: "string",
        description: "Only job changes first seen before this date (YYYY-MM-DD)"
      },
      company_domain: {
        type: "string",
        description: "Only job changes into this target account, by domain"
      },
      change_type: {
        type: "string",
        enum: [...CHANGE_TYPES],
        description: "new_hire, promotion or unknown"
      },
      limit: {
        type: "number",
        description: "Rows per page, 1-100. Default 25."
      },
      cursor: {
        type: "string",
        description: "pagination.next_cursor from the previous call"
      }
    },
    required: []
  }
};
