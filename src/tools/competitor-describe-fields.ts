/**
 * describe_fields — the filter values this workspace accepts.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import type { Row } from "../client/competitor-v2-tasks.js";
import { toToolOutput } from "./competitor-tasks-shared.js";

const OBJECTS = [
  "account",
  "contact",
  "signal",
  "buying_committee",
  "outreach",
  "opportunity",
  "job_postings"
] as const;

export const DescribeFieldsSchema = z.object({
  object: z.enum(OBJECTS).optional()
});

export type DescribeFieldsInput = z.infer<typeof DescribeFieldsSchema>;

export async function handleDescribeFields(
  client: LetterboxClient,
  args: DescribeFieldsInput
): Promise<string> {
  const response = await client.getApiV2<Row>("/fields", [
    ["object", args.object || "account"]
  ]);
  return toToolOutput(response?.data || {});
}

export const describeFieldsTool = {
  name: "describe_fields",
  description:
    "List every field of an object and the values this workspace uses: its competitors, opportunity stages, account owners, custom CRM fields and their values, priorities and stages. Call it before building a filter for find_accounts, prioritize_accounts, whats_changed, get_roi_report or export_audience, so filter values match exactly.",
  inputSchema: {
    type: "object",
    properties: {
      object: {
        type: "string",
        enum: [...OBJECTS],
        description: "Default account."
      }
    },
    required: []
  }
};
