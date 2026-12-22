import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";

// The Knowledge Base's company-size choices; letterbox rejects anything else.
export const KNOWLEDGE_BASE_COMPANY_SIZES = [
  "1-10",
  "11-50",
  "51-200",
  "201-500",
  "501-1000",
  "1001-5000",
  "5001-10000",
  "10001+"
] as const;

const NamedOptionSchema = z.object({
  name: z.string().min(1),
  value: z.string().optional(),
  code: z.string().optional()
});

const MixedNamedOptionSchema = z.union([z.string().min(1), NamedOptionSchema]);

// A size the model writes itself must be one of the options.
// get_knowledge_base_buyer_filters returns plain strings, so reading the list
// and sending it back with one addition works. A {name, value} object is still
// accepted for older callers; letterbox validates it, accepting what is
// already stored.
const CompanySizeOptionSchema = z.union([
  z.enum(KNOWLEDGE_BASE_COMPANY_SIZES),
  z.object({
    name: z.string().min(1),
    value: z.string().optional()
  })
]);

const COMPANY_SIZE_DESCRIPTION = `Company sizes (employee-count ranges): ${KNOWLEDGE_BASE_COMPANY_SIZES.join(", ")}. The sizes get_knowledge_base_buyer_filters returns can be sent back as they are.`;

const FULL_BUYING_COMMITTEE_DESCRIPTION =
  "Full Buying Committee tab: everyone involved in a buying decision. Competitor monitoring reads this tab to decide who counts as a buyer, and it is the only tab the app shows in a workspace that uses only competitor monitoring, so a buyer's job titles, excluded keywords and countries belong here. Send it when the user is setting or editing the committee, not to send back a copy you read: it can be generated in the background, and a committee sent here is kept as the user's edit from then on, so a stale copy can overwrite a newer generated one.";

const LOCATION_DESCRIPTION =
  'Countries, as names ("United States") or ISO 3166-1 alpha-2 codes ("US"). Unrecognized countries are rejected.';

const BuyerFilterGroupSchema = z.object({
  job_titles: z
    .array(z.string().min(1))
    .optional()
    .describe("Keywords in job title to include"),
  excluded_job_titles: z
    .array(z.string().min(1))
    .optional()
    .describe("Keywords in job title to exclude"),
  seniorities: z
    .array(MixedNamedOptionSchema)
    .optional()
    .describe(
      "Seniority levels: Individual Contributor, Manager, Director, Vice President, CXO or Owner / Partner"
    ),
  locations: z
    .array(MixedNamedOptionSchema)
    .optional()
    .describe(LOCATION_DESCRIPTION)
});

const COMMITTEE_SENIORITIES_MESSAGE =
  "The Full Buying Committee has no seniorities of its own: it uses the Decision Makers seniorities. Send them in decision_makers.seniorities instead.";

// The committee takes no seniorities: reject them instead of dropping them.
const CommitteeFilterGroupSchema = BuyerFilterGroupSchema.refine(
  (group) => group.seniorities === undefined,
  { message: COMMITTEE_SENIORITIES_MESSAGE, path: ["seniorities"] }
);

const CompanyFilterGroupSchema = z.object({
  company_sizes: z
    .array(CompanySizeOptionSchema)
    .optional()
    .describe(COMPANY_SIZE_DESCRIPTION),
  industries: z
    .array(MixedNamedOptionSchema)
    .optional()
    .describe("Industry filters"),
  excluded_industries: z
    .array(MixedNamedOptionSchema)
    .optional()
    .describe("Industries to exclude"),
  hq_locations: z
    .array(MixedNamedOptionSchema)
    .optional()
    .describe(`Company HQ locations. ${LOCATION_DESCRIPTION}`),
  is_all_company_size_checked: z
    .boolean()
    .optional()
    .describe("Whether all company-size options should be selected")
});

export const UpdateKnowledgeBaseBuyerFiltersSchema = z
  .object({
    company_filters: CompanyFilterGroupSchema.optional().describe(
      "Company-level filters"
    ),
    decision_makers: BuyerFilterGroupSchema.optional().describe(
      "Decision Makers tab"
    ),
    individual_contributors:
      BuyerFilterGroupSchema.optional().describe("End Users tab"),
    full_buying_committee: CommitteeFilterGroupSchema.optional().describe(
      FULL_BUYING_COMMITTEE_DESCRIPTION
    ),
    active_tab: z
      .enum(["aboveTheLine", "belowTheLine"])
      .optional()
      .describe(
        "Deprecated and ignored: the API no longer stores which editor tab is open. Accepted so older callers keep working."
      )
  })
  .refine(
    (value) =>
      Boolean(
        value.company_filters ||
        value.decision_makers ||
        value.individual_contributors ||
        value.full_buying_committee ||
        value.active_tab
      ),
    {
      message:
        "Provide at least one of company_filters, decision_makers, individual_contributors, full_buying_committee, or active_tab"
    }
  );

export type UpdateKnowledgeBaseBuyerFiltersInput = z.infer<
  typeof UpdateKnowledgeBaseBuyerFiltersSchema
>;

function mapBuyerFilterGroup(
  group?: UpdateKnowledgeBaseBuyerFiltersInput["decision_makers"]
) {
  if (!group) {
    return undefined;
  }

  return {
    ...(group.job_titles ? { jobTitle: group.job_titles } : {}),
    ...(group.excluded_job_titles
      ? { excludedJobTitle: group.excluded_job_titles }
      : {}),
    ...(group.seniorities ? { seniorities: group.seniorities } : {}),
    ...(group.locations ? { location: group.locations } : {})
  };
}

function mapCompanyFilterGroup(
  group?: UpdateKnowledgeBaseBuyerFiltersInput["company_filters"]
) {
  if (!group) {
    return undefined;
  }

  return {
    ...(group.company_sizes ? { companySize: group.company_sizes } : {}),
    ...(group.industries ? { industries: group.industries } : {}),
    ...(group.excluded_industries
      ? { excludedIndustries: group.excluded_industries }
      : {}),
    ...(group.hq_locations ? { hqLocation: group.hq_locations } : {}),
    ...(group.is_all_company_size_checked !== undefined
      ? { isAllCompanySizeChecked: group.is_all_company_size_checked }
      : {})
  };
}

export async function handleUpdateKnowledgeBaseBuyerFilters(
  client: LetterboxClient,
  args: UpdateKnowledgeBaseBuyerFiltersInput
): Promise<string> {
  try {
    const data = await client.updateKnowledgeBaseBuyerFilters({
      ...(args.company_filters
        ? { companyFilters: mapCompanyFilterGroup(args.company_filters) }
        : {}),
      ...(args.decision_makers
        ? { decisionMakers: mapBuyerFilterGroup(args.decision_makers) }
        : {}),
      ...(args.individual_contributors
        ? {
            individualContributors: mapBuyerFilterGroup(
              args.individual_contributors
            )
          }
        : {}),
      ...(args.full_buying_committee
        ? {
            fullBuyingCommittee: mapBuyerFilterGroup(args.full_buying_committee)
          }
        : {}),
      ...(args.active_tab ? { activeIndividualFilterTab: args.active_tab } : {})
    });

    return JSON.stringify(
      {
        success: true,
        message: "Knowledge base buyer filters updated successfully.",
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
        `Failed to update knowledge base buyer filters: ${error.message}`,
        { cause: error }
      );
    }
    throw error;
  }
}

const namedOptionJsonSchema = (valueKey: "value" | "code") => ({
  anyOf: [
    { type: "string" },
    {
      type: "object",
      properties: {
        name: { type: "string" },
        [valueKey]: { type: "string" }
      },
      required: ["name"]
    }
  ]
});

const buyerFilterGroupJsonSchema = (
  description: string,
  { seniorities = true }: { seniorities?: boolean } = {}
) => ({
  type: "object",
  description,
  properties: {
    job_titles: {
      type: "array",
      description: "Keywords in job title to include",
      items: { type: "string" }
    },
    excluded_job_titles: {
      type: "array",
      description: "Keywords in job title to exclude",
      items: { type: "string" }
    },
    ...(seniorities
      ? {
          seniorities: {
            type: "array",
            description:
              "Seniority levels: Individual Contributor, Manager, Director, Vice President, CXO or Owner / Partner",
            items: namedOptionJsonSchema("value")
          }
        }
      : {}),
    locations: {
      type: "array",
      description: LOCATION_DESCRIPTION,
      items: namedOptionJsonSchema("code")
    }
  }
});

export const updateKnowledgeBaseBuyerFiltersTool = {
  name: "update_knowledge_base_buyer_filters",
  description:
    "Update the knowledge-base buyer filters: company size, industries and HQ locations, plus each tab's keywords in job title, excluded keywords, seniorities and locations (tabs: decision_makers, individual_contributors = End Users, full_buying_committee). Competitor monitoring reads full_buying_committee only: titles saved to the other two tabs do not reach it. Within a group you send, each list you include replaces the stored list and lists you leave out are kept, so to add a keyword, read the current list with get_knowledge_base_buyer_filters and send it back with the addition. Industries are matched by name to the Knowledge Base's industry list; an unknown company size, industry, seniority or country is rejected with the offending values listed, and nothing is saved. The Full Buying Committee uses the Decision Makers seniorities. A member who can't edit workspace settings (Viewer) can't make this change. These filters drive who outreach and contact-finding workflows target: confirm the exact change with the user before calling.",
  inputSchema: {
    type: "object",
    properties: {
      company_filters: {
        type: "object",
        description: "Company-level knowledge-base filters",
        properties: {
          company_sizes: {
            type: "array",
            description: COMPANY_SIZE_DESCRIPTION,
            items: {
              anyOf: [
                { type: "string", enum: [...KNOWLEDGE_BASE_COMPANY_SIZES] },
                {
                  type: "object",
                  properties: {
                    name: { type: "string" },
                    value: { type: "string" }
                  },
                  required: ["name"]
                }
              ]
            }
          },
          industries: {
            type: "array",
            items: namedOptionJsonSchema("value")
          },
          excluded_industries: {
            type: "array",
            items: namedOptionJsonSchema("value")
          },
          hq_locations: {
            type: "array",
            description: `Company HQ locations. ${LOCATION_DESCRIPTION}`,
            items: namedOptionJsonSchema("code")
          },
          is_all_company_size_checked: {
            type: "boolean"
          }
        }
      },
      decision_makers: buyerFilterGroupJsonSchema("Decision Makers tab"),
      individual_contributors: buyerFilterGroupJsonSchema("End Users tab"),
      full_buying_committee: buyerFilterGroupJsonSchema(
        `${FULL_BUYING_COMMITTEE_DESCRIPTION} ${COMMITTEE_SENIORITIES_MESSAGE}`,
        { seniorities: false }
      ),
      active_tab: {
        type: "string",
        enum: ["aboveTheLine", "belowTheLine"],
        description:
          "Deprecated and ignored: the API no longer stores which editor tab is open."
      }
    }
  }
};
