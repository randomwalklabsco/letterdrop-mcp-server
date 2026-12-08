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
// A run of 9+ digits with phone punctuation. Dates and times have fewer
// digits per run, so "2026-11-24 10:00" is left alone.
const PHONE_PATTERN = /\+?\(?\d[\d\s().-]{7,}\d/g;
const DATE_LIKE = /^\d{4}-\d{2}-\d{2}/;

/**
 * A run log line holds whatever the step wrote, e.g. Get contact info's
 * "Email available: jane@gmail.com" / "Phone available: +1 …". Like every
 * person-returning tool, publish business details only: a consumer-mailbox
 * address and any phone number are hidden.
 */
export function toBusinessOnlyRunText(value: unknown): unknown {
  if (typeof value !== "string") return value;
  return value
    .replace(EMAIL_PATTERN, (address) =>
      businessEmailOf(address) ? address : "[email hidden]"
    )
    .replace(PHONE_PATTERN, (match) =>
      match.replace(/\D/g, "").length >= 9 && !DATE_LIKE.test(match)
        ? "[phone hidden]"
        : match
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
  const published = Array.isArray(run.steps)
    ? { ...run, steps: run.steps.map(toBusinessOnlyStep) }
    : run;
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
