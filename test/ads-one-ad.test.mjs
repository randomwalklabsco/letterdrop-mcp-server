// Bids and dates on the campaign tools; change, pause or remove
// one ad, and send a test of a draft.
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
const AD = "urn:li:sponsoredCreative:777";
const AD_PATH = `/ads/campaigns/42/ads/${encodeURIComponent(AD)}`;

test("the three ad tools are registered as writes in the ad account", () => {
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
  for (const name of ["ads_update_ad", "ads_remove_ad", "ads_send_test"]) {
    assert.ok(byName[name], name);
    assert.equal(byName[name].annotations.readOnlyHint, false, name);
    assert.equal(byName[name].annotations.openWorldHint, true, name);
    assert.ok(toolSchemas[name], name);
  }
  assert.equal(byName.ads_update_ad.annotations.destructiveHint, true);
  assert.equal(byName.ads_remove_ad.annotations.destructiveHint, true);
  assert.deepEqual(byName.ads_remove_ad.inputSchema.required, [
    "campaign_id",
    "creative_urn",
    "action",
    "confirm"
  ]);
});

test("each ad tool writes to its path with only what was given", async () => {
  const { calls, client } = recorder();
  await toolHandlers.ads_update_ad(client, {
    campaign_id: "42",
    creative_urn: AD,
    subject: "%FIRSTNAME%, hi"
  });
  await toolHandlers.ads_remove_ad(client, {
    campaign_id: "42",
    creative_urn: AD,
    action: "remove",
    confirm: true
  });
  await toolHandlers.ads_remove_ad(client, {
    campaign_id: "42",
    creative_urn: AD,
    action: "pause",
    confirm: true
  });
  await toolHandlers.ads_send_test(client, {
    campaign_id: "42",
    creative_urn: AD
  });
  assert.deepEqual(calls, [
    ["patch", AD_PATH, { subject: "%FIRSTNAME%, hi" }],
    ["post", `${AD_PATH}/status`, { action: "remove", confirm: true }],
    ["post", `${AD_PATH}/status`, { action: "pause", confirm: true }],
    ["post", `${AD_PATH}/test`, {}]
  ]);
  assert.equal(
    toolSchemas.ads_remove_ad.safeParse({ campaign_id: "42", creative_urn: AD })
      .success,
    false
  );
  // No action means no guess: "remove" can't be undone.
  assert.equal(
    toolSchemas.ads_remove_ad.safeParse({
      campaign_id: "42",
      creative_urn: AD,
      confirm: true
    }).success,
    false
  );
});

test("bids and dates pass through on create and update; end_date null clears it", async () => {
  const { calls, client } = recorder();
  await toolHandlers.ads_create_campaign(client, {
    type: "message",
    daily_budget: 40,
    bid_strategy: "manual",
    bid_amount: 0.4,
    start_date: "2027-01-05",
    end_date: "2027-01-31"
  });
  await toolHandlers.ads_update_campaign(client, {
    campaign_id: "42",
    bid_strategy: "automated",
    end_date: null
  });
  assert.deepEqual(calls, [
    [
      "post",
      "/ads/campaigns",
      {
        type: "message",
        daily_budget: 40,
        bid_strategy: "manual",
        bid_amount: 0.4,
        start_date: "2027-01-05",
        end_date: "2027-01-31"
      }
    ],
    [
      "patch",
      "/ads/campaigns/42",
      { bid_strategy: "automated", end_date: null }
    ]
  ]);
});

test("against an older Letterdrop API: bids, dates and the ad tools are explained", async () => {
  const old = recorder(
    new Error("unrecognized parameter(s): bid_strategy, start_date")
  );
  await assert.rejects(
    toolHandlers.ads_create_campaign(old.client, {
      type: "message",
      daily_budget: 40,
      bid_strategy: "automated",
      start_date: "2027-01-05"
    }),
    /Bids and dates can't be set from this Letterdrop version yet/
  );
  const noRoute = recorder(new Error(`No route PATCH /api/v2${AD_PATH}`));
  await assert.rejects(
    toolHandlers.ads_update_ad(noRoute.client, {
      campaign_id: "42",
      creative_urn: AD,
      body: "x"
    }),
    /isn't available from this Letterdrop version yet/
  );
});

test("ads_update_ad passes a new form, conversation or display through and says how each works", async () => {
  const { calls, client } = recorder();
  const form = {
    headline: "Get the guide",
    privacy_policy_url: "https://acme.com/privacy",
    thank_you_url: "https://acme.com/thanks"
  };
  const conversation = {
    subject: "A guide",
    messages: [
      {
        id: "a",
        text: "Hi",
        buttons: [{ text: "Site", action: "website", url: "https://acme.com" }]
      }
    ]
  };
  await toolHandlers.ads_update_ad(client, {
    campaign_id: "42",
    creative_urn: AD,
    form
  });
  await toolHandlers.ads_update_ad(client, {
    campaign_id: "42",
    creative_urn: AD,
    conversation,
    confirm: true
  });
  assert.deepEqual(calls, [
    ["patch", AD_PATH, { form }],
    ["patch", AD_PATH, { conversation, confirm: true }]
  ]);
  const schema = toolSchemas.ads_update_ad;
  assert.ok(
    schema.safeParse({
      campaign_id: "42",
      creative_urn: AD,
      display: {
        intro_text: "x",
        headline: "y",
        image_url: "https://a/b.png",
        landing_url: "https://a"
      }
    }).success
  );
  assert.equal(
    schema.safeParse({
      campaign_id: "42",
      creative_urn: AD,
      form: { headline: "x" }
    }).success,
    false
  );
  const tool = tools.find((t) => t.name === "ads_update_ad");
  for (const key of ["form", "conversation", "display"]) {
    assert.ok(tool.inputSchema.properties[key], key);
  }
  assert.match(tool.description, /replaced in one step/);
  const results = tools.find((t) => t.name === "ads_results");
  assert.match(results.description, /review_status/);
  const send = tools.find((t) => t.name === "ads_send_test");
  assert.match(send.description, /message or conversation ad/);
});

test("ad tools say how to save an edit in the ad platform's campaign manager", () => {
  for (const name of ["ads_add_ad", "ads_update_ad"]) {
    const tool = tools.find((t) => t.name === name);
    assert.match(tool.description, /landing page URL box/, name);
  }
});
