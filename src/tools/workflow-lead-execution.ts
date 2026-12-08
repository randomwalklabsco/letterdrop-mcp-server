/**
 * get_workflow_lead_execution — how one person moved through a workflow, over
 * GET /api/v2/workflows/{workflow_id}/runs/lookup.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import {
  businessEmailOf,
  toPublishedRecord,
  type Row
} from "../client/business-contact.js";

export const GetWorkflowLeadExecutionSchema = z.object({
  workflow_id: z.string().min(1).describe("The workflow's id"),
  lead: z
    .string()
    .min(1)
    .max(400)
    .describe("The person: work email, profile URL or full name")
});

export type GetWorkflowLeadExecutionInput = z.infer<
  typeof GetWorkflowLeadExecutionSchema
>;

const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9-]+(?:\.[A-Z0-9-]+)*\.[A-Z]{2,}/gi;
const URL_PATTERN = /\b(?:https?|wss?):\/\/\S+/gi;
// A run of 9+ digits with phone punctuation that is not part of a word, an id
// or a path ("dm_lead_1754974531268", ".../activity:7212.../"), and does not
// run into a time ("24-11-2026 10:00" stops before ":00").
const PHONE_PATTERN = /(?<![\w/])\+?\(?\d[\d\s().-]{7,}\d(?![\w:/])/g;
const LEADING_DATE = /^\d{4}-\d{2}-\d{2}\s*/;
// "5001-10000" is a company size and a bare 16+ digit run is an id (a phone
// number has at most 15 digits), so neither is a phone number.
const PLAIN_RANGE = /^\d{1,6}-\d{1,6}$/;
const LONG_ID = /^\d{16,}$/;

function hidePhoneNumber(match: string): string {
  // "2026-11-24 (415) 555-0100": keep the date, check what follows it.
  const date = (match.match(LEADING_DATE) || [""])[0];
  const rest = match.slice(date.length);
  const isPhone =
    rest.replace(/\D/g, "").length >= 9 &&
    !PLAIN_RANGE.test(rest) &&
    !LONG_ID.test(rest);
  return isPhone ? `${date}[phone hidden]` : match;
}

// URLs are left whole: their long digit runs are post and object ids.
function hidePhoneNumbers(line: string): string {
  return line
    .split(new RegExp(`(${URL_PATTERN.source})`, "i"))
    .map((part, index) =>
      index % 2 === 1 ? part : part.replace(PHONE_PATTERN, hidePhoneNumber)
    )
    .join("");
}

/**
 * A run log line holds whatever the step wrote, e.g. Get contact info's
 * "Email available: jane@gmail.com" / "Phone available: +1 …". Like every
 * person-returning tool, publish business details only: a consumer-mailbox
 * address and any phone number are hidden.
 */
export function toBusinessOnlyRunText(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return hidePhoneNumbers(
    value.replace(EMAIL_PATTERN, (address) =>
      businessEmailOf(address) ? address : "[email hidden]"
    )
  );
}

function toBusinessOnlyStep(step: Row): Row {
  return {
    ...step,
    step_status_details: toBusinessOnlyRunText(step.step_status_details),
    step_reason: toBusinessOnlyRunText(step.step_reason),
    step_details: Array.isArray(step.step_details)
      ? step.step_details.map(toBusinessOnlyRunText)
      : step.step_details
  };
}

export async function handleGetWorkflowLeadExecution(
  client: LetterboxClient,
  args: GetWorkflowLeadExecutionInput
): Promise<string> {
  const run: Row = toPublishedRecord(
    await client.lookupWorkflowRun(args.workflow_id, args.lead)
  );
  // run_last_step carries an AI Question filter's reasoning when it stops
  // someone, so it is scrubbed like step text.
  const published: Row = {
    ...run,
    run_last_step: toBusinessOnlyRunText(run.run_last_step)
  };
  if (Array.isArray(run.steps)) {
    published.steps = run.steps.map(toBusinessOnlyStep);
  }
  return JSON.stringify(published, null, 2);
}

export const getWorkflowLeadExecutionTool = {
  name: "get_workflow_lead_execution",
  description:
    "How one person moved through a workflow, from their latest run: when they entered, the run's status and last step, and every step with its status, the reason (why a filter passed or failed, why an action was skipped) and its date. Find the person by work email, profile URL or name; run_matched_by says which matched, and name_partial means only part of the name matched, so check contact_name before reporting the run. Personal emails and phone numbers in step text are hidden. A 404 means the workflow is not in this workspace or the person never entered it.",
  inputSchema: {
    type: "object",
    properties: {
      workflow_id: {
        type: "string",
        description:
          "The workflow's id: the last part of its URL in the app (/workflows/<id>)"
      },
      lead: {
        type: "string",
        description: "The person: work email, profile URL or full name"
      }
    },
    required: ["workflow_id", "lead"]
  }
};
