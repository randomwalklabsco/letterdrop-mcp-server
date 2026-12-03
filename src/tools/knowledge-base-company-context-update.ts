/**
 * update_knowledge_base_company_context — edit the Knowledge Base company
 * description and who-we-sell-to text, over PUT /api/v2/company-context.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";

const MAX_LENGTH = 20000;

export const UpdateKnowledgeBaseCompanyContextSchema = z
  .object({
    company_description: z
      .string()
      .max(MAX_LENGTH)
      .optional()
      .describe("New company description. An empty string clears it."),
    who_we_sell_to: z
      .string()
      .max(MAX_LENGTH)
      .optional()
      .describe("New who-we-sell-to text. An empty string clears it.")
  })
  .strict()
  .refine(
    (value) =>
      value.company_description !== undefined ||
      value.who_we_sell_to !== undefined,
    { message: "Provide at least one of company_description or who_we_sell_to" }
  );

export type UpdateKnowledgeBaseCompanyContextInput = z.infer<
  typeof UpdateKnowledgeBaseCompanyContextSchema
>;

export async function handleUpdateKnowledgeBaseCompanyContext(
  client: LetterboxClient,
  args: UpdateKnowledgeBaseCompanyContextInput
): Promise<string> {
  try {
    const data = await client.updateKnowledgeBaseCompanyContext({
      ...(args.company_description !== undefined
        ? { company_description: args.company_description }
        : {}),
      ...(args.who_we_sell_to !== undefined
        ? { who_we_sell_to: args.who_we_sell_to }
        : {})
    });
    return JSON.stringify(
      {
        success: true,
        company_description: data.company_description,
        who_we_sell_to: data.who_we_sell_to,
        closed_won_profile_regenerating: Boolean(
          data.closed_won_profile_regenerating
        ),
        ...(data.closed_won_profile_regenerating
          ? {
              note: "Who-we-sell-to changed, so the closed-won profile may be regenerated in the background (only when the workspace has enough CRM closed-won data)."
            }
          : {})
      },
      null,
      2
    );
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(
        `Failed to update knowledge base company context: ${error.message}`,
        { cause: error }
      );
    }
    throw error;
  }
}

export const updateKnowledgeBaseCompanyContextTool = {
  name: "update_knowledge_base_company_context",
  description:
    "Replace the knowledge base's company description and/or who-we-sell-to text. A field you leave out is unchanged; each field you send replaces the whole stored text, so read it first with get_knowledge_base_company_context when editing. Changing who-we-sell-to may regenerate the workspace's closed-won profile in the background, when the workspace has enough CRM closed-won data. This text steers AI-generated outreach and account research: confirm the exact new text with the user before calling.",
  inputSchema: {
    type: "object",
    properties: {
      company_description: {
        type: "string",
        maxLength: MAX_LENGTH,
        description: "New company description. An empty string clears it."
      },
      who_we_sell_to: {
        type: "string",
        maxLength: MAX_LENGTH,
        description: "New who-we-sell-to text. An empty string clears it."
      }
    },
    additionalProperties: false
  }
};
