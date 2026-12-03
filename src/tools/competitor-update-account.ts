/**
 * update_account — claim, dismiss or confirm an account so the
 * daily list stops returning it. Letterdrop only; never the CRM.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { toWorkStatus, type Row } from "../client/competitor-v2-tasks.js";
import { toToolOutput } from "./competitor-tasks-shared.js";

const ACTIONS = [
  "claim",
  "unclaim",
  "dismiss",
  "undismiss",
  "confirm_evaluating"
] as const;

export const UpdateAccountSchema = z.object({
  account_id: z.string().min(1),
  action: z.enum(ACTIONS),
  note: z.string().max(500).optional(),
  until: z.string().optional()
});

export type UpdateAccountInput = z.infer<typeof UpdateAccountSchema>;

// What work_status needs beyond the action response's claim/dismiss fields.
const WORK_STATUS_READ_FIELDS = [
  "crm_is_customer",
  "crm_has_open_opp",
  "outreach_started",
  "outreach_last_date"
];

export async function handleUpdateAccount(
  client: LetterboxClient,
  args: UpdateAccountInput
): Promise<string> {
  const accountPath = `/accounts/${encodeURIComponent(args.account_id)}`;
  const response = await client.writeApiV2<Row>(
    "post",
    `${accountPath}/actions`,
    {
      action: args.action,
      ...(args.note ? { note: args.note } : {}),
      ...(args.until && args.action === "dismiss" ? { until: args.until } : {})
    }
  );
  const state = (response?.data || {}) as Row;
  // The action response carries only the claim/dismiss state: re-read the
  // CRM and outreach fields so work_status is not guessed from their absence.
  // The action is already saved: a failed re-read (429, 5xx, timeout) leaves
  // work_status null rather than reporting the action as failed.
  let account: Row | null = null;
  try {
    const accountResponse = await client.getApiV2<Row>(
      accountPath,
      [
        ["fields", WORK_STATUS_READ_FIELDS.join(",")],
        ["include", ""]
      ],
      { allowNotFound: true }
    );
    account = (accountResponse?.data?.account || null) as Row | null;
  } catch {
    account = null;
  }
  return toToolOutput({
    ...state,
    work_status: account ? toWorkStatus({ ...account, ...state }) : null
  });
}

export const updateAccountTool = {
  name: "update_account",
  description:
    "Record a decision about one account in Letterdrop (not in the CRM) so prioritize_accounts stops returning it: claim (you are working it), unclaim, dismiss (hide it until `until` or until a newer signal arrives), undismiss, or confirm_evaluating (your team confirmed it is evaluating vendors). Add a short `note` saying why. Only act on an account the user named or agreed to; returns the account's new state and work_status (null if the account could not be re-read).",
  inputSchema: {
    type: "object",
    properties: {
      account_id: {
        type: "string",
        description:
          "From prioritize_accounts or find_accounts, e.g. domain:acme.com"
      },
      action: { type: "string", enum: [...ACTIONS] },
      note: { type: "string", description: "Why, in a sentence." },
      until: {
        type: "string",
        description: "With dismiss: YYYY-MM-DD the dismissal lapses after."
      }
    },
    required: ["account_id", "action"]
  }
};
