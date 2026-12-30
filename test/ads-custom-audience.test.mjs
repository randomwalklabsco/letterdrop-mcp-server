// Custom audiences: lists built from account filters, targeted by audience_id.
import assert from "node:assert/strict";
import test from "node:test";
import { toolHandlers, toolSchemas, tools } from "../dist/tools/index.js";

const AUDIENCE_ID = "64b2995fa5e51757000000aa";
const custom_audience = {
  name: "High priority US",
  filters: {
    account_priority: ["High"],
    company_hq_country: "US",
    crm_is_customer: false
  }
};

const recorder = (answer = async () => ({ ok: true })) => {
  const calls = [];
  return {
    calls,
    client: {
      writeAdsApiV2: async (...call) => {
        calls.push(call);
        return answer();
      }
    }
  };
};

test("a custom audience's filters go out as given, and a campaign names it", async () => {
  const { client, calls } = recorder();
  await toolHandlers.ads_sync_audience(
    client,
    toolSchemas.ads_sync_audience.parse({ custom_audience })
  );
  await toolHandlers.ads_create_campaign(
    client,
    toolSchemas.ads_create_campaign.parse({
      type: "display",
      daily_budget: 25,
      audience_id: AUDIENCE_ID
    })
  );
  assert.deepEqual(calls[0], ["post", "/ads/audience", { custom_audience }]);
  assert.equal(calls[1][2].audience_id, AUDIENCE_ID);
  assert.equal("audience" in calls[1][2], false);
});

test("filters the weekly rebuild can't apply are refused, not dropped", () => {
  const accepts = (filters) =>
    toolSchemas.ads_sync_audience.safeParse({
      custom_audience: { name: "A", filters }
    }).success;
  assert.equal(accepts({ preset: "sell_now" }), true);
  assert.equal(accepts({ search: "acme" }), false);
  assert.equal(accepts({ filter: { account_domain: "a.com" } }), false);
  assert.equal(accepts({ crm_has_opp: true }), false);
  assert.equal(accepts({ account_viewed_ads: false }), false);
});

test("the published schema lists the filters the tool accepts", () => {
  const tool = tools.find(({ name }) => name === "ads_sync_audience");
  const published =
    tool.inputSchema.properties.custom_audience.properties.filters.properties;
  const accepted =
    toolSchemas.ads_sync_audience.shape.custom_audience.unwrap().shape.filters
      .shape;
  assert.deepEqual(Object.keys(published).sort(), Object.keys(accepted).sort());
  Object.values(published).forEach((property) => assert.ok(property));
});

test("an older Letterdrop API gets a plain answer", async () => {
  const { client } = recorder(async () => {
    throw new Error("unrecognized parameter(s): custom_audience");
  });
  await assert.rejects(
    toolHandlers.ads_sync_audience(client, { custom_audience }),
    /Custom audiences aren't available/
  );
});
