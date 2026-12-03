import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";

export const GetKnowledgeBaseBuyerFiltersSchema = z.object({}).strict();

export type GetKnowledgeBaseBuyerFiltersInput = z.infer<
  typeof GetKnowledgeBaseBuyerFiltersSchema
>;

export async function handleGetKnowledgeBaseBuyerFilters(
  client: LetterboxClient,
  _args: GetKnowledgeBaseBuyerFiltersInput
): Promise<string> {
  try {
    const data = await client.getKnowledgeBaseBuyerFilters();

    return JSON.stringify(
      {
        success: true,
        message: "Knowledge base buyer filters fetched successfully.",
        companyFilters: data.companyFilters,
        decisionMakers: data.decisionMakers,
        individualContributors: data.individualContributors,
        fullBuyingCommittee: data.fullBuyingCommittee
      },
      null,
      2
    );
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(
        `Failed to fetch knowledge base buyer filters: ${error.message}`,
        { cause: error }
      );
    }
    throw error;
  }
}

export const getKnowledgeBaseBuyerFiltersTool = {
  name: "get_knowledge_base_buyer_filters",
  description:
    'Fetch the current knowledge-base buyer filters: company size, industries and HQ locations, plus the keywords in job title, excluded keywords, seniorities and locations for the Decision Makers, End Users (individualContributors) and Full Buying Committee tabs (the committee uses the Decision Makers seniorities). Values are plain strings: company sizes, industry and seniority names, and countries as ISO 3166-1 alpha-2 codes, so a list can be edited and sent back to update_knowledge_base_buyer_filters as it is. An empty list means no restriction, and so does a company-size list with every size ("all sizes").',
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  }
};
