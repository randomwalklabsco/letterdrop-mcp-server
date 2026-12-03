/**
 * add_target_accounts — add companies to the workspace's target accounts, over
 * POST /api/v2/target-accounts.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { toToolTargetAccount } from "./target-accounts-list.js";

const TargetAccountInputSchema = z.object({
  company_domain: z
    .string()
    .min(1)
    .describe("The company's website domain, e.g. acme.com"),
  company_name: z.string().optional().describe("Company name (optional)")
});

export const TargetAccountsAddSchema = z.object({
  accounts: z
    .array(TargetAccountInputSchema)
    .min(1)
    .max(1000)
    .describe("Up to 1000 companies to add")
});

export type TargetAccountsAddInput = z.infer<typeof TargetAccountsAddSchema>;

export async function handleTargetAccountsAdd(
  client: LetterboxClient,
  args: TargetAccountsAddInput
): Promise<string> {
  const result = await client.addTargetAccounts(
    args.accounts.map((account) => ({
      company_domain: account.company_domain,
      ...(account.company_name ? { company_name: account.company_name } : {})
    }))
  );
  return JSON.stringify(
    {
      added: result.added ?? 0,
      rejected: result.rejected || [],
      target_accounts: ((result.target_accounts as unknown[]) || []).map(
        (account) => toToolTargetAccount(account as Record<string, unknown>)
      )
    },
    null,
    2
  );
}

export const targetAccountsAddTool = {
  name: "add_target_accounts",
  description:
    "Add companies to the workspace's target accounts by domain. Up to 1000 per call. An account already in the workspace is updated, not duplicated, so repeating a call adds nothing new. Each company is matched to its company page in the background. Confirm the list with the user before adding.",
  inputSchema: {
    type: "object",
    properties: {
      accounts: {
        type: "array",
        description: "Up to 1000 companies to add",
        items: {
          type: "object",
          properties: {
            company_domain: {
              type: "string",
              description: "The company's website domain, e.g. acme.com"
            },
            company_name: {
              type: "string",
              description: "Company name (optional)"
            }
          },
          required: ["company_domain"]
        }
      }
    },
    required: ["accounts"]
  }
};
