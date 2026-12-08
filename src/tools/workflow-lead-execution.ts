/**
 * get_workflow_lead_execution — how one person moved through a workflow, over
 * GET /api/v2/workflows/{workflow_id}/runs/lookup.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { toPublishedRecord } from "../client/business-contact.js";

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

export async function handleGetWorkflowLeadExecution(
  client: LetterboxClient,
  args: GetWorkflowLeadExecutionInput
): Promise<string> {
  const run = await client.lookupWorkflowRun(args.workflow_id, args.lead);
  return JSON.stringify(toPublishedRecord(run), null, 2);
}

export const getWorkflowLeadExecutionTool = {
  name: "get_workflow_lead_execution",
  description:
    "How one person moved through a workflow, from their latest run: when they entered, the run's status and last step, and every step with its status, the reason (why a filter passed or failed, why an action was skipped) and its date. Find the person by work email, profile URL or name; run_matched_by says which matched. A 404 means the workflow is not in this workspace or the person never entered it.",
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
