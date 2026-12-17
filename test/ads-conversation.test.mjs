// Conversation ads: the tree goes through as given, and an older Letterdrop
// API that can't make them is explained.
import assert from "node:assert/strict";
import test from "node:test";
import { toolHandlers, toolSchemas } from "../dist/tools/index.js";

const conversation = {
  subject: "A guide for you",
  messages: [
    {
      id: "start",
      text: "Want our guide?",
      buttons: [
        { text: "Yes", action: "next", next: "guide" },
        { text: "Book a demo", action: "form" }
      ]
    },
    {
      id: "guide",
      text: "Here it is.",
      buttons: [{ text: "Open", action: "website", url: "https://acme.com/g" }]
    }
  ],
  form: {
    headline: "Demo",
    privacy_policy_url: "https://acme.com/privacy",
    thank_you_url: "https://acme.com/thanks"
  }
};

const recording = () => {
  const calls = [];
  return {
    calls,
    client: {
      writeAdsApiV2: async (method, path, body) => {
        calls.push([method, path, body]);
        return { ok: true };
      }
    }
  };
};

test("ads_create_campaign passes a conversation campaign's goal", async () => {
  const { client, calls } = recording();
  const args = toolSchemas.ads_create_campaign.parse({
    type: "conversation",
    goal: "website_visits",
    daily_budget: 10
  });
  await toolHandlers.ads_create_campaign(client, args);
  assert.deepEqual(calls[0], [
    "post",
    "/ads/campaigns",
    { type: "conversation", goal: "website_visits", daily_budget: 10 }
  ]);
  assert.equal(
    toolSchemas.ads_create_campaign.safeParse({
      type: "conversation",
      goal: "clicks",
      daily_budget: 10
    }).success,
    false
  );
});

test("ads_add_ad passes the conversation tree as given", async () => {
  const { client, calls } = recording();
  const args = toolSchemas.ads_add_ad.parse({
    campaign_id: "77",
    conversation
  });
  await toolHandlers.ads_add_ad(client, args);
  assert.deepEqual(calls[0], [
    "post",
    "/ads/campaigns/77/ads",
    { conversation }
  ]);
  assert.equal(
    toolSchemas.ads_add_ad.safeParse({
      campaign_id: "77",
      conversation,
      message: {
        subject: "x",
        body: "y",
        call_to_action: "z",
        form: conversation.form
      }
    }).success,
    false
  );
});

test("against an older Letterdrop API, conversation ads are explained", async () => {
  const older = {
    writeAdsApiV2: async (method, path) => {
      if (path === "/ads/campaigns") {
        throw new Error(
          "type: Invalid enum value. Expected 'display' | 'message', received 'conversation'"
        );
      }
      throw new Error("unrecognized parameter(s): conversation");
    }
  };
  await assert.rejects(
    toolHandlers.ads_create_campaign(older, {
      type: "conversation",
      daily_budget: 10
    }),
    /Conversation ads aren't available from this Letterdrop version/
  );
  await assert.rejects(
    toolHandlers.ads_add_ad(older, { campaign_id: "77", conversation }),
    /Conversation ads aren't available from this Letterdrop version/
  );
});
