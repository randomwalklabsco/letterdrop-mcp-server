// Total budget, targeting by name and edits, lead form cleanup.
import assert from "node:assert/strict";
import test from "node:test";
import { toolHandlers, toolSchemas, tools } from "../dist/tools/index.js";

const recorder = (answer = { ok: true }) => {
  const calls = [];
  return {
    calls,
    client: {
      writeAdsApiV2: async (method, path, body) => {
        calls.push([method, path, body]);
        if (answer instanceof Error) throw answer;
        return answer;
      }
    }
  };
};
const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));

test("campaign tools take total_budget and targeting by name", async () => {
  const create = byName.ads_create_campaign.inputSchema.properties;
  assert.ok(create.total_budget);
  assert.match(create.seniorities.description, /Director/);
  assert.match(
    create.job_functions.description,
    /Customer Success and Support/
  );
  const update = byName.ads_update_campaign.inputSchema.properties;
  for (const key of [
    "total_budget",
    "seniorities",
    "job_functions",
    "locations",
    "targeting_mode"
  ]) {
    assert.ok(update[key], key);
  }
  assert.ok(
    toolSchemas.ads_update_campaign.safeParse({
      campaign_id: "1",
      total_budget: null,
      seniorities: ["VP"],
      targeting_mode: "add"
    }).success
  );

  const { calls, client } = recorder();
  await toolHandlers.ads_update_campaign(client, {
    campaign_id: "42",
    job_functions: ["Sales"],
    targeting_mode: "add",
    total_budget: null
  });
  assert.deepEqual(calls, [
    [
      "patch",
      "/ads/campaigns/42",
      {
        job_functions: ["urn:li:function:25"],
        targeting_mode: "add",
        total_budget: null
      }
    ]
  ]);
});

test("an older Letterdrop refusing the new fields gets a plain message", async () => {
  const { client } = recorder(
    new Error("unrecognized parameter(s): total_budget")
  );
  await assert.rejects(
    toolHandlers.ads_create_campaign(client, {
      type: "message",
      daily_budget: 40,
      total_budget: 1000
    }),
    /aren't available from this Letterdrop version/
  );
});

test("ads_cleanup_lead_forms lists, then archives on confirm", async () => {
  const tool = byName.ads_cleanup_lead_forms;
  assert.ok(tool);
  assert.equal(tool.annotations.readOnlyHint, false);
  assert.equal(tool.annotations.destructiveHint, true);
  assert.equal(tool.annotations.openWorldHint, true);
  const { calls, client } = recorder({ orphan_forms: [], archived: [] });
  await toolHandlers.ads_cleanup_lead_forms(client, {});
  await toolHandlers.ads_cleanup_lead_forms(client, {
    confirm: true,
    form_ids: ["1"]
  });
  assert.deepEqual(calls, [
    ["post", "/ads/lead-forms/cleanup", {}],
    ["post", "/ads/lead-forms/cleanup", { confirm: true, form_ids: ["1"] }]
  ]);
  const old = recorder(
    new Error("No route POST /api/v2/ads/lead-forms/cleanup")
  );
  await assert.rejects(
    toolHandlers.ads_cleanup_lead_forms(old.client, {}),
    /campaign manager/
  );
});

test("job titles pass through as names, only when asked", async () => {
  for (const tool of ["ads_create_campaign", "ads_update_campaign"]) {
    const props = byName[tool].inputSchema.properties;
    assert.ok(props.job_titles, tool);
    assert.match(props.use_buyer_titles.description, /Only when the user asks/);
    assert.match(
      props.use_buyer_titles.description,
      /can't combine them with job titles/
    );
    assert.match(byName[tool].description, /can't combine/);
  }
  assert.match(byName.ads_sync_audience.description, /lead_form_publishing/);
  assert.match(byName.ads_update_campaign.description, /lead_form_fix/);
});
