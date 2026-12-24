// The ads tools call /api/v2/ads/* and pass the API's answers (and
// refusals) through.
import assert from "node:assert/strict";
import test from "node:test";

import { toolHandlers, toolSchemas, tools } from "../dist/tools/index.js";
import { envelope, fakeLetterbox, queryOf } from "./fake-letterbox.mjs";

const ACCOUNT = "urn:li:sponsoredAccount:1";

test("ads_status reads /ads/status for the named ad account", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/ads/status": envelope({
      connection: { campaigns_allowed: true },
      campaigns: []
    })
  });
  const text = await toolHandlers.ads_status(client, {
    ad_account_urn: ACCOUNT
  });
  assert.deepEqual(JSON.parse(text), {
    connection: { campaigns_allowed: true },
    campaigns: []
  });
  assert.deepEqual(queryOf(calls[0]), { ad_account_urn: [ACCOUNT] });
  await toolHandlers.ads_status(client, { include_senders: true });
  assert.deepEqual(queryOf(calls[1]), { include_senders: ["true"] });
  await toolHandlers.ads_status(client, { include_ads: true });
  assert.deepEqual(queryOf(calls[2]), { include_ads: ["true"] });
});

test("ads_sync_audience posts only what was given", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/ads/audience": envelope({ actions: [], ready: true })
  });
  await toolHandlers.ads_sync_audience(client, {
    audience: "marketing"
  });
  assert.deepEqual(calls[0].body, { audience: "marketing" });
});

test("ads_create_campaign posts the campaign", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/ads/campaigns": envelope({
      campaign_id: "1001",
      status: "DRAFT"
    })
  });
  const args = toolSchemas.ads_create_campaign.parse({
    type: "display",
    daily_budget: 25,
    seniorities: ["urn:li:seniority:6"]
  });
  const result = JSON.parse(
    await toolHandlers.ads_create_campaign(client, args)
  );
  assert.equal(result.status, "DRAFT");
  assert.deepEqual(calls[0].body, {
    type: "display",
    daily_budget: 25,
    seniorities: ["urn:li:seniority:6"]
  });
});

test("ads_add_ad puts the campaign id in the path", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/ads/campaigns/1001/ads": envelope({
      creative_urn: "urn:li:sponsoredCreative:1"
    })
  });
  const display = {
    intro_text: "Intro",
    headline: "Headline",
    image_url: "https://example.com/a.png",
    landing_url: "https://example.com"
  };
  await toolHandlers.ads_add_ad(client, {
    campaign_id: "1001",
    display
  });
  assert.deepEqual(calls[0].body, { display });
  assert.equal(
    toolSchemas.ads_add_ad.safeParse({ campaign_id: "1" }).success,
    false
  );
});

test("ads_add_ad passes the sender as the user named them and surfaces sender_not_approved", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/ads/campaigns/1002/ads": () => ({
      status: 409,
      body: {
        error: {
          code: "sender_not_approved",
          message: "Ask the user to request Jane Doe."
        }
      }
    })
  });
  const message = {
    sender: "https://example.com/in/jane-doe",
    subject: "Hi",
    body: "Body",
    call_to_action: "Learn more",
    form: {
      headline: "Get it",
      privacy_policy_url: "https://example.com/privacy",
      thank_you_url: "https://example.com/thanks"
    }
  };
  await assert.rejects(
    toolHandlers.ads_add_ad(client, { campaign_id: "1002", message }),
    (error) => error.status === 409 && error.code === "sender_not_approved"
  );
  assert.deepEqual(calls[0].body, { message });
  // The sender ads_create_campaign checked is the default.
  const { sender, ...withoutSender } = message;
  assert.equal(
    toolSchemas.ads_add_ad.safeParse({
      campaign_id: "1",
      message: withoutSender
    }).success,
    true
  );
});

test("ads_update_campaign is a PATCH and surfaces the API's refusal", async () => {
  const { client, calls } = fakeLetterbox({
    "PATCH /api/v2/ads/campaigns/1001": () => ({
      status: 409,
      body: {
        error: {
          code: "confirmation_required",
          message: "Turning a campaign on starts spending."
        }
      }
    })
  });
  await assert.rejects(
    toolHandlers.ads_update_campaign(client, {
      campaign_id: "1001",
      status: "ACTIVE"
    }),
    (error) =>
      error.status === 409 &&
      error.code === "confirmation_required" &&
      /starts spending/.test(error.message)
  );
  assert.equal(calls[0].method, "PATCH");
  assert.deepEqual(calls[0].body, { status: "ACTIVE" });
});

test("the ads tools are annotated as acting in the ad account", () => {
  const byName = Object.fromEntries(tools.map((tool) => [tool.name, tool]));
  assert.equal(byName.ads_status.annotations.readOnlyHint, true);
  assert.equal(byName.ads_update_campaign.annotations.destructiveHint, true);
  for (const name of [
    "ads_status",
    "ads_sync_audience",
    "ads_create_campaign",
    "ads_add_ad",
    "ads_update_campaign"
  ]) {
    assert.equal(byName[name].annotations.openWorldHint, true, name);
  }
});

test("ads_results reads /ads/results with the date range and campaign ids", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/ads/results": envelope({ campaigns: [], totals: null })
  });
  const text = await toolHandlers.ads_results(client, {
    start_date: "2026-12-01",
    end_date: "2026-12-15",
    campaign_ids: ["1001", "1002"]
  });
  assert.deepEqual(JSON.parse(text), { campaigns: [], totals: null });
  assert.deepEqual(queryOf(calls[0]), {
    start_date: ["2026-12-01"],
    end_date: ["2026-12-15"],
    campaign_ids: ["1001,1002"]
  });
  await toolHandlers.ads_results(client, {});
  assert.deepEqual(queryOf(calls[1]), {});
  assert.equal(
    toolSchemas.ads_results.safeParse({ start_date: "Dec 1" }).success,
    false
  );
  const tool = tools.find((t) => t.name === "ads_results");
  assert.equal(tool.annotations.readOnlyHint, true);
});

test("ads_create_campaign passes the sender; a message ad may leave it out", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/ads/campaigns": envelope({ campaign_id: "1001" })
  });
  await toolHandlers.ads_create_campaign(client, {
    type: "message",
    daily_budget: 10,
    sender: "Jane Doe"
  });
  assert.deepEqual(calls[0].body, {
    type: "message",
    daily_budget: 10,
    sender: "Jane Doe"
  });
  const parsed = toolSchemas.ads_add_ad.safeParse({
    campaign_id: "1001",
    message: {
      subject: "s",
      body: "b",
      call_to_action: "c",
      form: {
        headline: "h",
        privacy_policy_url: "https://example.com/privacy",
        thank_you_url: "https://example.com"
      }
    }
  });
  assert.equal(parsed.success, true);
});

test("against an older Letterdrop API: sender is dropped, message.sender asked for, results explained", async () => {
  const writes = [];
  const older = {
    writeAdsApiV2: async (method, path, body) => {
      writes.push([path, body]);
      if (path === "/ads/campaigns" && "sender" in body) {
        throw new Error("unrecognized parameter(s): sender");
      }
      if (path.endsWith("/ads") && body.message && !body.message.sender) {
        throw new Error("message.sender: Required");
      }
      return { campaign_id: "77" };
    },
    getAdsResults: async () => {
      throw new Error("No route GET /ads/results");
    }
  };
  const created = JSON.parse(
    await toolHandlers.ads_create_campaign(older, {
      type: "message",
      daily_budget: 10,
      sender: "Jane Doe"
    })
  );
  assert.equal(created.campaign_id, "77");
  assert.equal(created.sender.approved, null);
  assert.deepEqual(writes[1], [
    "/ads/campaigns",
    { type: "message", daily_budget: 10 }
  ]);
  await assert.rejects(
    toolHandlers.ads_add_ad(older, {
      campaign_id: "77",
      message: {
        subject: "s",
        body: "b",
        call_to_action: "c",
        form: {
          headline: "h",
          privacy_policy_url: "https://example.com/privacy",
          thank_you_url: "https://example.com"
        }
      }
    }),
    /Pass message\.sender/
  );
  await assert.rejects(
    toolHandlers.ads_results(older, {}),
    /aren't available from this Letterdrop version/
  );
  // Other refusals pass through unchanged.
  await assert.rejects(
    toolHandlers.ads_create_campaign(
      {
        writeAdsApiV2: async () => {
          throw new Error("daily_budget: too small");
        }
      },
      { type: "message", daily_budget: 1, sender: "Jane Doe" }
    ),
    /daily_budget: too small/
  );
});

test("ads_status answers without ads when the API doesn't know include_ads yet", async () => {
  const calls = [];
  const client = {
    getAdsStatus: async (urn, options) => {
      calls.push(options);
      if (options.includeAds) {
        throw new Error(
          "Validation failed: unrecognized parameter(s): include_ads"
        );
      }
      return { connection: { campaigns_allowed: true }, campaigns: [] };
    }
  };
  const text = await toolHandlers.ads_status(client, { include_ads: true });
  assert.deepEqual(JSON.parse(text), {
    connection: { campaigns_allowed: true },
    campaigns: [],
    ads_note:
      "Listing ads isn't available from this Letterdrop version yet; the rest of the status is complete."
  });
  assert.deepEqual(calls, [
    { includeSenders: false, includeAds: true },
    { includeSenders: false }
  ]);
});

test("ads_status passes other errors through", async () => {
  const client = {
    getAdsStatus: async () => {
      throw new Error("unrecognized parameter(s): include_ads");
    }
  };
  await assert.rejects(
    toolHandlers.ads_status(client, {}),
    /unrecognized parameter/
  );
  const failing = {
    getAdsStatus: async () => {
      throw new Error("LinkedIn Ads isn't connected");
    }
  };
  await assert.rejects(
    toolHandlers.ads_status(failing, { include_ads: true }),
    /isn't connected/
  );
});

test("ads tool descriptions name no platform-specific ID format", async () => {
  const { tools } = await import("../dist/tools/index.js");
  const surface = JSON.stringify(
    tools.filter((tool) => tool.name.startsWith("ads_"))
  );
  assert.equal(/urn:li/i.test(surface), false);
});

test("seniority and job function names become the platform's IDs", async () => {
  const { toPlatformTargetingIds, SENIORITY_IDS, JOB_FUNCTION_IDS } =
    await import("../dist/tools/ads.js");
  assert.deepEqual(
    toPlatformTargetingIds(
      ["Director", "vp", "urn:li:seniority:8"],
      SENIORITY_IDS,
      "seniority"
    ),
    ["urn:li:seniority:6", "urn:li:seniority:7", "urn:li:seniority:8"]
  );
  assert.deepEqual(
    toPlatformTargetingIds(["Sales"], JOB_FUNCTION_IDS, "function"),
    ["urn:li:function:25"]
  );
  assert.equal(
    toPlatformTargetingIds(undefined, SENIORITY_IDS, "seniority"),
    undefined
  );
});

test("ads_update_campaign says how to switch a campaign to job titles", () => {
  const tool = tools.find(({ name }) => name === "ads_update_campaign");
  assert.match(tool.description, /then send the titles with replace/);
});

test("ads_update_campaign asks for confirm on a live budget or bid", () => {
  const tool = tools.find(({ name }) => name === "ads_update_campaign");
  assert.match(
    tool.description,
    /a new budget or bid also needs confirm: true/
  );
  assert.match(
    tool.inputSchema.properties.confirm.description,
    /new budget or bid of a campaign that is already on/
  );
});
