// GET-10974: the buyer filter tools read and write API v2. These pin the
// translation both ways and the HTTP calls the client makes.
import assert from "node:assert/strict";
import test from "node:test";

import { LetterboxClient } from "../dist/client/letterbox-client.js";
import {
  fromBuyerFiltersV2,
  toBuyerFiltersV2Body
} from "../dist/client/knowledge-base-v2.js";
import {
  UpdateKnowledgeBaseBuyerFiltersSchema,
  updateKnowledgeBaseBuyerFiltersTool
} from "../dist/tools/knowledge-base-buyer-filters-update.js";

const V2_FILTERS = {
  company_sizes: ["201-500"],
  company_industries: ["Software Development"],
  company_excluded_industries: [],
  company_hq_countries: ["US"],
  decision_makers: {
    contact_job_titles: ["VP Sales"],
    contact_excluded_job_titles: [],
    contact_seniorities: ["Vice President"],
    contact_countries: ["US"]
  },
  end_users: {
    contact_job_titles: ["Account Executive"],
    contact_excluded_job_titles: [],
    contact_seniorities: [],
    contact_countries: []
  },
  full_buying_committee: {
    contact_job_titles: ["CFO"],
    contact_excluded_job_titles: [],
    contact_seniorities: [],
    contact_countries: []
  }
};

function stubClient(responses) {
  const calls = [];
  const client = new LetterboxClient({ apiUrl: "http://letterbox.invalid" });
  const respond = (method) => async (url, body) => {
    calls.push({ method, url, body });
    return { data: { data: responses[`${method} ${url}`], meta: {} } };
  };
  client.client = {
    get: respond("get"),
    put: respond("put"),
    post: respond("post")
  };
  return { client, calls };
}

test("the tools' groups map to the v2 body, sending only what was given", () => {
  assert.deepEqual(
    toBuyerFiltersV2Body({
      companyFilters: {
        companySize: ["11-50", { name: "51-200", value: "51-200" }],
        industries: [{ name: "Software Development", value: "4" }],
        hqLocation: [{ name: "United States", code: "US" }, "Canada"],
        isAllCompanySizeChecked: false
      },
      decisionMakers: {
        jobTitle: ["VP Sales"],
        seniorities: [{ name: "CXO", value: "CXO" }]
      },
      individualContributors: { location: ["GB"] },
      fullBuyingCommittee: { jobTitle: ["CFO"], excludedJobTitle: [] }
    }),
    {
      company_sizes: ["11-50", "51-200"],
      company_industries: ["Software Development"],
      company_hq_countries: ["US", "Canada"],
      decision_makers: {
        contact_job_titles: ["VP Sales"],
        contact_seniorities: ["CXO"]
      },
      end_users: { contact_countries: ["GB"] },
      full_buying_committee: {
        contact_job_titles: ["CFO"],
        contact_excluded_job_titles: []
      }
    }
  );
});

test("all sizes is every size, as the editor stores it, and overrides any sizes sent", () => {
  assert.deepEqual(
    toBuyerFiltersV2Body({
      companyFilters: { companySize: ["11-50"], isAllCompanySizeChecked: true }
    }),
    {
      company_sizes: [
        "1-10",
        "11-50",
        "51-200",
        "201-500",
        "501-1000",
        "1001-5000",
        "5001-10000",
        "10001+"
      ]
    }
  );
  assert.deepEqual(toBuyerFiltersV2Body({ companyFilters: {} }), {});
});

test("v2 buyer filters read back as the tools' groups, in plain strings", () => {
  const groups = fromBuyerFiltersV2(V2_FILTERS);
  assert.deepEqual(groups.companyFilters, {
    companySize: ["201-500"],
    industries: ["Software Development"],
    excludedIndustries: [],
    hqLocation: ["US"]
  });
  assert.deepEqual(groups.decisionMakers, {
    jobTitle: ["VP Sales"],
    excludedJobTitle: [],
    seniorities: ["Vice President"],
    location: ["US"]
  });
  assert.deepEqual(groups.individualContributors.jobTitle, [
    "Account Executive"
  ]);
  assert.equal("seniorities" in groups.fullBuyingCommittee, false);
  assert.equal("activeIndividualFilterTab" in groups, false);
});

test("the read-back round-trips into the same v2 body", () => {
  const groups = fromBuyerFiltersV2(V2_FILTERS);
  const body = toBuyerFiltersV2Body(groups);
  assert.deepEqual(body.decision_makers, V2_FILTERS.decision_makers);
  assert.deepEqual(body.company_hq_countries, ["US"]);
  assert.equal("contact_seniorities" in body.full_buying_committee, false);
});

test("the client reads and writes buyer filters on /api/v2/buyer-filters", async () => {
  const { client, calls } = stubClient({
    "get /api/v2/buyer-filters": V2_FILTERS,
    "put /api/v2/buyer-filters": V2_FILTERS
  });
  const read = await client.getKnowledgeBaseBuyerFilters();
  assert.deepEqual(read.companyFilters.companySize, ["201-500"]);
  const written = await client.updateKnowledgeBaseBuyerFilters({
    decisionMakers: { jobTitle: ["VP Sales"] },
    activeIndividualFilterTab: "belowTheLine"
  });
  assert.deepEqual(written.decisionMakers.jobTitle, ["VP Sales"]);
  assert.deepEqual(calls[1], {
    method: "put",
    url: "/api/v2/buyer-filters",
    body: { decision_makers: { contact_job_titles: ["VP Sales"] } }
  });
});

test("an update with only the old tab setting saves nothing and reads back", async () => {
  const { client, calls } = stubClient({
    "get /api/v2/buyer-filters": V2_FILTERS
  });
  const result = await client.updateKnowledgeBaseBuyerFilters({
    activeIndividualFilterTab: "belowTheLine"
  });
  assert.deepEqual(
    calls.map((call) => `${call.method} ${call.url}`),
    ["get /api/v2/buyer-filters"]
  );
  assert.deepEqual(result.decisionMakers.jobTitle, ["VP Sales"]);
});

test("a v2 invalid_values error reaches the tool as its message", () => {
  const client = new LetterboxClient({ apiUrl: "http://letterbox.invalid" });
  assert.throws(
    () =>
      client.handleError(
        Object.assign(new Error("Request failed with status code 422"), {
          isAxiosError: true,
          response: {
            status: 422,
            data: {
              error: {
                code: "invalid_values",
                message:
                  "Unrecognized buyer filter values: company_sizes (huge). Nothing was saved."
              }
            }
          }
        })
      ),
    /company_sizes \(huge\)/
  );
});

test("committee seniorities are rejected at the tool, not dropped", () => {
  const parsed = UpdateKnowledgeBaseBuyerFiltersSchema.safeParse({
    full_buying_committee: { job_titles: ["CFO"], seniorities: ["CXO"] }
  });
  assert.equal(parsed.success, false);
  assert.match(parsed.error.issues[0].message, /decision_makers\.seniorities/);
  assert.equal(
    "seniorities" in
      updateKnowledgeBaseBuyerFiltersTool.inputSchema.properties
        .full_buying_committee.properties,
    false
  );
  assert.equal(
    "seniorities" in
      updateKnowledgeBaseBuyerFiltersTool.inputSchema.properties.decision_makers
        .properties,
    true
  );
});

test("an update that maps to no list fails instead of reporting success", async () => {
  for (const params of [
    { companyFilters: { isAllCompanySizeChecked: false } },
    { fullBuyingCommittee: { seniorities: ["CXO"] } },
    {
      companyFilters: { isAllCompanySizeChecked: false },
      activeIndividualFilterTab: "belowTheLine"
    }
  ]) {
    const { client, calls } = stubClient({
      "get /api/v2/buyer-filters": V2_FILTERS
    });
    await assert.rejects(
      client.updateKnowledgeBaseBuyerFilters(params),
      /Nothing to save/
    );
    assert.deepEqual(calls, []);
  }
});
