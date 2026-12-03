/**
 * list_target_accounts — the companies on the workspace's Target Accounts
 * page, over GET /api/v2/target-accounts.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { toPublishedRecord } from "../client/business-contact.js";

type Row = Record<string, any>;

/** A v2 target account in the tool's shape: the company page under a neutral name. */
export function toToolTargetAccount(account: Row): Row {
  const published = toPublishedRecord(account || {});
  return {
    id: published.id ?? "",
    company_name: published.company_name ?? "",
    company_domain: published.company_domain ?? "",
    company_page_url: published.company_page_url ?? "",
    source: published.source ?? "",
    created_at: published.created_at ?? null
  };
}

export const TargetAccountsListSchema = z.object({
  search: z
    .string()
    .optional()
    .describe("A domain (exact), or the start of the company name"),
  limit: z
    .number()
    .int()
    .min(1)
    .max(100)
    .optional()
    .describe("Accounts per page, 1-100. Default 25."),
  cursor: z
    .string()
    .optional()
    .describe("pagination.next_cursor from the previous call")
});

export type TargetAccountsListInput = z.infer<typeof TargetAccountsListSchema>;

export async function handleTargetAccountsList(
  client: LetterboxClient,
  args: TargetAccountsListInput
): Promise<string> {
  const result = await client.listTargetAccounts({
    search: args.search,
    pageSize: args.limit,
    cursor: args.cursor
  });
  return JSON.stringify(
    {
      target_accounts: result.target_accounts.map(toToolTargetAccount),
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

export const targetAccountsListTool = {
  name: "list_target_accounts",
  description:
    "List the workspace's target accounts (the companies on the Target Accounts page): id, company name, domain, company page URL and source (upload, or the CRM it was synced from). Use the id or domain with remove_target_accounts. Page with `cursor` from pagination.next_cursor.",
  inputSchema: {
    type: "object",
    properties: {
      search: {
        type: "string",
        description: "A domain (exact), or the start of the company name"
      },
      limit: {
        type: "number",
        description: "Accounts per page, 1-100. Default 25."
      },
      cursor: {
        type: "string",
        description: "pagination.next_cursor from the previous call"
      }
    },
    required: []
  }
};
