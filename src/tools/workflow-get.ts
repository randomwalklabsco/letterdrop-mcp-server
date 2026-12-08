/**
 * get_workflow — one automation workflow's steps, over
 * GET /api/v2/workflows/{workflow_id}.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";

export const GetWorkflowSchema = z.object({
  workflow_id: z.string().min(1).describe("The workflow's id")
});

export type GetWorkflowInput = z.infer<typeof GetWorkflowSchema>;

export async function handleGetWorkflow(
  client: LetterboxClient,
  args: GetWorkflowInput
): Promise<string> {
  const workflow = await client.getWorkflow(args.workflow_id);
  return JSON.stringify(workflow, null, 2);
}

export const getWorkflowTool = {
  name: "get_workflow",
  description:
    "One of the workspace's automation workflows: its name, status, link in the app, and its steps in order (the source that brings people in, then each filter and action), each with a label and the steps it leads to. Step settings are not returned. Use it to explain what a workflow does before looking at how one person moved through it with get_workflow_lead_execution.",
  inputSchema: {
    type: "object",
    properties: {
      workflow_id: {
        type: "string",
        description:
          "The workflow's id: the last part of its URL in the app (/workflows/<id>)"
      }
    },
    required: ["workflow_id"]
  }
};
