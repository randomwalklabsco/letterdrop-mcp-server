/**
 * GET-10974: the Knowledge Base tools on the published API v2
 * (/api/v2/buyer-filters, /api/v2/company-context) instead of the v1
 * /knowledge-base/* routes.
 *
 * The tools' contract is unchanged: the client still takes the camelCase
 * groups the tools build (companyFilters, decisionMakers,
 * individualContributors, fullBuyingCommittee) and returns them. These pure
 * maps translate to the v2 body and back. v2 speaks plain values (size and
 * industry names, ISO country codes), so the groups read back as plain
 * strings, which the update tool accepts as they are.
 */
import type {
  KnowledgeBaseBuyerFilterGroup,
  KnowledgeBaseBuyerFiltersResponse,
  KnowledgeBaseCompanyFilterGroup
} from "../types/index.js";
import { KNOWLEDGE_BASE_COMPANY_SIZES } from "../tools/knowledge-base-buyer-filters-update.js";

type Option = string | { name?: string; value?: string; code?: string };

export interface BuyerFiltersV2PersonaFilters {
  contact_job_titles?: string[];
  contact_excluded_job_titles?: string[];
  contact_seniorities?: string[];
  contact_countries?: string[];
}

export interface BuyerFiltersV2 {
  company_sizes?: string[];
  company_industries?: string[];
  company_excluded_industries?: string[];
  company_hq_countries?: string[];
  decision_makers?: BuyerFiltersV2PersonaFilters;
  end_users?: BuyerFiltersV2PersonaFilters;
  full_buying_committee?: BuyerFiltersV2PersonaFilters;
}

export interface BuyerFiltersV2UpdateParams {
  companyFilters?: KnowledgeBaseCompanyFilterGroup;
  decisionMakers?: KnowledgeBaseBuyerFilterGroup;
  individualContributors?: KnowledgeBaseBuyerFilterGroup;
  fullBuyingCommittee?: KnowledgeBaseBuyerFilterGroup;
}

const optionNames = (options: Option[]): string[] =>
  options
    .map((option) =>
      typeof option === "string" ? option : option?.name || option?.value || ""
    )
    .map((name) => String(name).trim())
    .filter(Boolean);

// A country goes as its ISO code when the caller has one, else its name;
// v2 accepts either.
const countryValues = (options: Option[]): string[] =>
  options
    .map((option) =>
      typeof option === "string" ? option : option?.code || option?.name || ""
    )
    .map((value) => String(value).trim())
    .filter(Boolean);

function toPersonaV2(
  group: KnowledgeBaseBuyerFilterGroup,
  { seniorities }: { seniorities: boolean }
): BuyerFiltersV2PersonaFilters {
  return {
    ...(Array.isArray(group.jobTitle)
      ? { contact_job_titles: group.jobTitle }
      : {}),
    ...(Array.isArray(group.excludedJobTitle)
      ? { contact_excluded_job_titles: group.excludedJobTitle }
      : {}),
    ...(seniorities && Array.isArray(group.seniorities)
      ? { contact_seniorities: optionNames(group.seniorities) }
      : {}),
    ...(Array.isArray(group.location)
      ? { contact_countries: countryValues(group.location) }
      : {})
  };
}

/** The client's update params -> the PUT /api/v2/buyer-filters body. */
export function toBuyerFiltersV2Body(
  params: BuyerFiltersV2UpdateParams
): BuyerFiltersV2 {
  const body: BuyerFiltersV2 = {};
  const company = params.companyFilters;
  if (company) {
    // "All sizes" goes as every size, the way the Knowledge Base editor
    // stores it: letterbox then sets its All sizes flag itself. An empty list
    // filters the same but shows in the editor as All sizes unticked.
    if (company.isAllCompanySizeChecked === true) {
      body.company_sizes = [...KNOWLEDGE_BASE_COMPANY_SIZES];
    } else if (Array.isArray(company.companySize)) {
      body.company_sizes = optionNames(company.companySize);
    }
    if (Array.isArray(company.industries)) {
      body.company_industries = optionNames(company.industries);
    }
    if (Array.isArray(company.excludedIndustries)) {
      body.company_excluded_industries = optionNames(
        company.excludedIndustries
      );
    }
    if (Array.isArray(company.hqLocation)) {
      body.company_hq_countries = countryValues(company.hqLocation);
    }
  }
  const groups: Array<
    [keyof BuyerFiltersV2, KnowledgeBaseBuyerFilterGroup | undefined, boolean]
  > = [
    ["decision_makers", params.decisionMakers, true],
    ["end_users", params.individualContributors, true],
    // The committee uses the Decision Makers seniorities; it has none.
    ["full_buying_committee", params.fullBuyingCommittee, false]
  ];
  for (const [key, group, seniorities] of groups) {
    if (!group) continue;
    const persona = toPersonaV2(group, { seniorities });
    if (Object.keys(persona).length) {
      (body as Record<string, unknown>)[key] = persona;
    }
  }
  return body;
}

const list = (values: unknown): string[] =>
  Array.isArray(values) ? values.map((value) => String(value)) : [];

function fromPersonaV2(
  persona: BuyerFiltersV2PersonaFilters | undefined
): KnowledgeBaseBuyerFilterGroup {
  return {
    jobTitle: list(persona?.contact_job_titles),
    excludedJobTitle: list(persona?.contact_excluded_job_titles),
    seniorities: list(persona?.contact_seniorities),
    location: list(persona?.contact_countries)
  };
}

/** A /api/v2/buyer-filters BuyerFilters object -> the tools' groups. */
export function fromBuyerFiltersV2(
  data: BuyerFiltersV2 | undefined
): KnowledgeBaseBuyerFiltersResponse {
  // The committee has no seniorities of its own (it uses the Decision Makers').
  const fullBuyingCommittee = fromPersonaV2(data?.full_buying_committee);
  delete fullBuyingCommittee.seniorities;
  return {
    companyFilters: {
      companySize: list(data?.company_sizes),
      industries: list(data?.company_industries),
      excludedIndustries: list(data?.company_excluded_industries),
      hqLocation: list(data?.company_hq_countries)
    },
    decisionMakers: fromPersonaV2(data?.decision_makers),
    individualContributors: fromPersonaV2(data?.end_users),
    fullBuyingCommittee
  };
}
