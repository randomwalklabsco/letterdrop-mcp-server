/**
 * remove_target_accounts — remove companies from the workspace's target
 * accounts, over DELETE /api/v2/target-accounts.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";

export const TargetAccountsRemoveSchema = z
  .object({
    ids: z
      .array(z.string())
      .optional()
      .describe("Target account ids, from list_target_accounts"),
    company_domains: z.array(z.string()).optional().describe("Company domains")
  })
  .refine(
    (value) => Boolean(value.ids?.length || value.company_domains?.length),
    { message: "Send at least one of ids or company_domains" }
  );

export type TargetAccountsRemoveInput = z.infer<
  typeof TargetAccountsRemoveSchema
>;

export async function handleTargetAccountsRemove(
  client: LetterboxClient,
  args: TargetAccountsRemoveInput
): Promise<string> {
  const result = await client.removeTargetAccounts({
    ids: args.ids,
    companyDomains: args.company_domains
  });
  return JSON.stringify(
    {
      removed: result.removed ?? 0,
      removed_ids: result.removed_ids || [],
      skipped: result.skipped || []
    },
    null,
    2
  );
}

export const targetAccountsRemoveTool = {
  name: "remove_target_accounts",
  description:
    "Remove companies from the workspace's target accounts by id or domain. Accounts synced from a CRM are skipped and reported (remove them in the CRM). A company that is not a target account is ignored, so repeating a call removes nothing more. Contacts already found at a removed company are kept. Confirm with the user before removing.",
  inputSchema: {
    type: "object",
    properties: {
      ids: {
        type: "array",
        items: { type: "string" },
        description: "Target account ids, from list_target_accounts"
      },
      company_domains: {
        type: "array",
        items: { type: "string" },
        description: "Company domains"
      }
    },
    required: []
  }
};
