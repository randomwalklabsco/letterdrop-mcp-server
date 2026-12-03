import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";

export const GetKnowledgeBaseCompanyContextSchema = z.object({}).strict();

export type GetKnowledgeBaseCompanyContextInput = z.infer<
  typeof GetKnowledgeBaseCompanyContextSchema
>;

export async function handleGetKnowledgeBaseCompanyContext(
  client: LetterboxClient,
  _args: GetKnowledgeBaseCompanyContextInput
): Promise<string> {
  try {
    const data = await client.getKnowledgeBaseCompanyContext();
    const companyDescription = (data.company_description ?? "").trim();
    const whoWeSellTo = (data.who_we_sell_to ?? "").trim();
    const isEmpty = !companyDescription && !whoWeSellTo;

    return JSON.stringify(
      {
        company_description: companyDescription,
        who_we_sell_to: whoWeSellTo,
        ...(isEmpty
          ? {
              note: "The workspace has not filled in its company details yet. Draft a short description from the company's website and ask the user to confirm it, rather than asking them to write one."
            }
          : {})
      },
      null,
      2
    );
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(
        `Failed to fetch knowledge base company context: ${error.message}`,
        { cause: error }
      );
    }
    throw error;
  }
}

export const getKnowledgeBaseCompanyContextTool = {
  name: "get_knowledge_base_company_context",
  description:
    'Fetch what the user\'s company does and who it sells to, as written in the workspace\'s Knowledge Base ("Company Details" and "Who do you sell to?"). Use it whenever you need the user\'s offer or product, for example when setting up outreach or writing a message, instead of asking the user to describe their company.',
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  }
};
