/**
 * Ads: set up draft campaigns on one Letterdrop audience
 * in the customer's own ad account on the professional network's ad platform, over /api/v2/ads/*.
 *
 * The server enforces the rules whatever is sent: everything is created as a
 * DRAFT, audience expansion and the Audience Network are off, every campaign
 * excludes customers, open deals and competitors, only the "Letterdrop
 * Signals" campaign group is touched, a targeting under 300 members or a
 * daily budget under 10 is refused, and turning a campaign on, or a new
 * budget or bid on one that is on, needs confirm.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import {
  V2FilterShape,
  V2_FILTER_JSON_SCHEMA,
  V2_PRESETS
} from "../client/competitor-v2-tasks.js";

/** The message of whatever a client call threw. */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error ?? "");
}

const adAccountUrn = z
  .string()
  .optional()
  .describe(
    "The `urn` value of an account in ads_status (default_ad_account_urn is the default). Default: the workspace's default ad account."
  );
const audience = z
  .enum(["sell_now", "marketing"])
  .optional()
  .describe("sell_now (default) or marketing");

const AD_ACCOUNT_PROPERTY = {
  type: "string",
  description:
    "The `urn` value of an account in ads_status (default_ad_account_urn is the default). Default: the workspace's default ad account."
};
const AUDIENCE_PROPERTY = {
  type: "string",
  enum: ["sell_now", "marketing"],
  description:
    "Which Letterdrop list to target: sell_now (default; High, Medium and Low priority accounts, no customers or open deals) or marketing (adds Nurture)."
};

const audienceId = z
  .string()
  .regex(/^[0-9a-f]{24}$/i, "an audience_id from ads_status")
  .optional();
const AUDIENCE_ID_PROPERTY = {
  type: "string",
  description:
    "A custom audience's `audience_id`, from ads_status `custom_audiences`. Instead of `audience`."
};

// The account filters a custom audience's weekly rebuild can apply: the
// dedicated ones, without free-text search and filter[...].
const CUSTOM_AUDIENCE_FILTER_KEYS = [
  "account_vendors",
  "account_vendor_cycle_stage",
  "account_priority",
  "account_icp_fit",
  "account_viewed_ads",
  "company_size",
  "company_hq_country",
  "crm_has_account",
  "crm_is_customer",
  "crm_has_opp",
  "crm_latest_opp_stage",
  "crm_account_owner_email",
  "crm_account_owner_name",
  "crm_latest_opp_owner_email",
  "outreach_status",
  "outreach_attribution",
  "latest_signal_within_days",
  "latest_signal_after",
  "latest_signal_before",
  "crm_custom_fields"
] as const;
const customAudience = z
  .object({
    name: z.string().min(1).max(100).optional(),
    filters: z
      .object({
        ...(Object.fromEntries(
          CUSTOM_AUDIENCE_FILTER_KEYS.map((key) => [key, V2FilterShape[key]])
        ) as Pick<
          typeof V2FilterShape,
          (typeof CUSTOM_AUDIENCE_FILTER_KEYS)[number]
        >),
        // These two only narrow in one direction.
        account_viewed_ads: z.literal(true).optional(),
        crm_has_opp: z.literal(false).optional(),
        preset: z.enum(V2_PRESETS).optional()
      })
      .strict()
  })
  .strict()
  .optional();
const CUSTOM_AUDIENCE_PROPERTY = {
  type: "object",
  description:
    "A list of the user's own, built from account filters and rebuilt from them every week. Without `audience_id` it makes a new audience (`name` required); with it, it replaces that audience's filters, and campaigns that use it pick up the new list. Instead of `audience`.",
  properties: {
    name: { type: "string", description: "100 characters at most" },
    filters: {
      type: "object",
      description:
        "At least one. Different filters must all hold; values of one filter are alternatives. Same names and values as find_accounts.",
      properties: {
        preset: {
          type: "string",
          enum: [...V2_PRESETS],
          description:
            "Start from a prebuilt list; the other filters narrow it."
        },
        ...Object.fromEntries(
          CUSTOM_AUDIENCE_FILTER_KEYS.map((key) => [
            key,
            V2_FILTER_JSON_SCHEMA[key]
          ])
        ),
        account_viewed_ads: { type: "boolean", enum: [true] },
        crm_has_opp: {
          type: "boolean",
          enum: [false],
          description:
            "false: no CRM opportunity. For accounts with one, list crm_latest_opp_stage."
        }
      },
      additionalProperties: false
    }
  },
  required: ["filters"]
};

const CUSTOM_AUDIENCES_UNAVAILABLE =
  "Custom audiences aren't available from this Letterdrop version yet. Use audience sell_now or marketing, or try again after the next Letterdrop update.";
const refusedCustomAudience = (error: unknown) =>
  /unrecognized parameter\(s\):[^;]*\b(audience_id|custom_audience)\b/.test(
    errorMessage(error)
  );

const json = (value: unknown) => JSON.stringify(value, null, 2);
const withoutUndefined = (value: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  );

// ── ads_status ─────────────────────────────────────────────────────

export const AdsStatusSchema = z.object({
  ad_account_urn: adAccountUrn,
  include_senders: z.boolean().optional(),
  include_ads: z.boolean().optional()
});

const ADS_LIST_UNAVAILABLE =
  "Listing ads isn't available from this Letterdrop version yet; the rest of the status is complete.";

export async function handleAdsStatus(
  client: LetterboxClient,
  args: z.infer<typeof AdsStatusSchema>
): Promise<string> {
  const includeSenders = args.include_senders === true;
  try {
    return json(
      await client.getAdsStatus(args.ad_account_urn, {
        includeSenders,
        ...(args.include_ads === true ? { includeAds: true } : {})
      })
    );
  } catch (error) {
    // An older Letterdrop API refuses include_ads: answer without the ads.
    if (
      args.include_ads !== true ||
      !/unrecognized parameter\(s\):[^;]*\binclude_ads\b/.test(
        errorMessage(error)
      )
    ) {
      throw error;
    }
    const status = await client.getAdsStatus(args.ad_account_urn, {
      includeSenders
    });
    return json({ ...status, ads_note: ADS_LIST_UNAVAILABLE });
  }
}

export const adsStatusTool = {
  name: "ads_status",
  description:
    "Where the workspace's ads setup stands. Call it first. `ready_for_campaigns` says whether ads_create_campaign can run; when false, `blockers` say what's missing and `next_step` how to fix the first one. `ready_to_activate` says whether a campaign can be turned on: drafts can be made while the exclusion list is still matching, but turning one on can't (`activation_blockers` says why), so nothing reaches customers or open deals. Returns the ads setup (`campaigns_allowed`: it can create campaigns; `image_ads_allowed`: it can run image ads as the company page, and `image_ads_note` says why not. When `campaigns_allowed` is false, give the user `next_step` (re-link). When only `image_ads_allowed` is false and the user wants an image ad, give them `image_ads_note`: `next_step` then covers campaigns, not image ads), the ad accounts with the linked member's role, the Letterdrop audiences and the exclusion list in the ad account (`ad_segment_urn` empty means not uploaded yet; the ad platform takes up to 48 hours to match; `can_target` and `targeting_note` say whether a campaign can target each audience now), `custom_audiences` (the workspace's own lists, made here or in Letterdrop: `audience_id`, `list` with what's on it, the same upload state, and a `warning` when campaigns would exclude everyone on it), the campaigns in the Letterdrop Signals campaign group (each with `daily_budget`, `total_budget`, `start_date`, `end_date`, `bid` and `targeting`: the audiences, seniorities, job functions and locations it targets, the excluded lists and `audience_expansion`; `warnings` flag a campaign that targets everyone at the companies, or one running while the exclusion list isn't ready), `live_without_exclusions` (campaigns running, maybe turned on in the ad platform, before the exclusion list can exclude anyone: tell the user and offer to pause them), `lead_form_publishing` (whether the linked member can publish lead forms for this ad account, from the last check or form; `can_publish: unknown` until ads_sync_audience or a message campaign checks it; `can_publish: false` adds a `lead_form_cannot_publish` blocker with `fix`, for message and conversation ads with a lead form only), `lead_form_links` (lead form links saved from the last message ad and ones on the ad account's existing lead forms, to suggest; always confirm them with the user), and, with `include_senders: true`, `message_senders`: `known_senders` (senders of the ad account's existing message ads, so approved) and `account_members` (people who manage the ad account; not necessarily approved senders). The ad platform has no list of approved senders. With `include_ads: true`, each campaign also lists its `ads`: `status`, the ad platform's review (`review_status`, `rejection_reasons`), whether it's `serving` (`serving_hold_reasons` say why not), and a message ad's `subject`, `sender` and `body`, or a conversation ad's `conversation` (`first_message` and its `messages` with their buttons); `content_error` when one ad's message couldn't be read just then. Use it when the user asks about their ads or which one to change.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      include_senders: {
        type: "boolean",
        description:
          "true also lists who can send message ads. Slower; ads_add_ad looks the sender up itself, so use it only when the user wants to see the choices."
      },
      include_ads: {
        type: "boolean",
        description:
          "true also lists each campaign's ads with their review state and copy, conversation ads with their messages and buttons. Slower."
      }
    },
    required: []
  }
};

// ── ads_results ────────────────────────────────────────────────────

const isoDate = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD")
  .optional();

export const AdsResultsSchema = z.object({
  ad_account_urn: adAccountUrn,
  start_date: isoDate,
  end_date: isoDate,
  campaign_ids: z.array(z.string().regex(/^\d+$/)).max(50).optional()
});

export async function handleAdsResults(
  client: LetterboxClient,
  args: z.infer<typeof AdsResultsSchema>
): Promise<string> {
  try {
    return json(
      await client.getAdsResults({
        adAccountUrn: args.ad_account_urn,
        startDate: args.start_date,
        endDate: args.end_date,
        campaignIds: args.campaign_ids
      })
    );
  } catch (error) {
    // An older Letterdrop API has no results route.
    if (/No route GET \S*\/ads\/results/.test(errorMessage(error))) {
      throw new Error(
        "Campaign results aren't available from this Letterdrop version yet. Ask the user to check them in the ad platform's campaign manager for now."
      );
    }
    throw error;
  }
}

export const adsResultsTool = {
  name: "ads_results",
  description:
    "How the Letterdrop Signals campaigns are doing, from the ad platform's reporting: per campaign and in total, spend (in `currency`), impressions, clicks, CTR, cost per click and landing page clicks, and for message and conversation campaigns sends, opens, open rate, button clicks, leads, lead form opens and cost per lead. A conversation campaign also has `button_clicks`: every button of its ads in tree order with its clicks (`next` names the message a button opens), and `path_clicks`: each route from the first message to a website or form button with the clicks on its last button (`shared: true` when another route also reaches part of it, so the count includes those people). Together they show which paths people took; both list only campaigns with button clicks in the range, and `button_clicks_note` says when some couldn't be read. A website conversions campaign also reports `website_conversions`. Each campaign also lists its `ads` with `status`, the ad platform's `review_status` and `rejection_reasons`, and whether each is `serving` (`serving_hold_reasons` when not); `ads_note` says when they couldn't be read. Default range: the last 30 days. Numbers settle over 24 hours. Lead contact details aren't included; they're in the ad platform's lead form results. Works with any ads access that can read reports, including a Viewer role.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      start_date: {
        type: "string",
        description:
          "First day, YYYY-MM-DD (UTC). Default: 29 days before end_date."
      },
      end_date: {
        type: "string",
        description: "Last day, YYYY-MM-DD (UTC). Default: today."
      },
      campaign_ids: {
        type: "array",
        items: { type: "string" },
        description:
          "Campaign ids from ads_status. Default: every Letterdrop Signals campaign."
      }
    },
    required: []
  }
};

// ── ads_sync_audience ──────────────────────────────────────────────

export const AdsSyncAudienceSchema = z.object({
  ad_account_urn: adAccountUrn,
  audience,
  audience_id: audienceId,
  custom_audience: customAudience,
  refresh: z.boolean().optional()
});

export async function handleAdsSyncAudience(
  client: LetterboxClient,
  args: z.infer<typeof AdsSyncAudienceSchema>
): Promise<string> {
  try {
    return json(
      await client.writeAdsApiV2(
        "post",
        "/ads/audience",
        withoutUndefined({ ...args })
      )
    );
  } catch (error) {
    if (refusedCustomAudience(error)) {
      throw new Error(CUSTOM_AUDIENCES_UNAVAILABLE);
    }
    throw error;
  }
}

export const adsSyncAudienceTool = {
  name: "ads_sync_audience",
  description:
    "Put the Letterdrop audience and the exclusion list (customers, open deals, tracked competitors) into the ad account as company lists. Safe to rerun: what already exists is left alone (`actions` says what was done); refresh: true re-uploads both now instead of waiting for the weekly refresh. The ad platform takes up to 48 hours to match a new list; campaigns can be created once `ready` is true. For any other list, pass `custom_audience` with a `name` and account `filters` (show the user the filters first): the same call again finds it by name instead of adding another, and the reply's `audience_id` is what ads_create_campaign takes. `audience_name_taken` means that name has other filters. An audience of customers or open deals comes back with a `warning`: every Letterdrop campaign excludes them. It also checks that the linked member can publish lead forms (a test form, archived at once); `lead_form_publishing.can_publish: false` gives the reason and `fix` to pass on before making message ads. Confirm with the user before the first run.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      audience: AUDIENCE_PROPERTY,
      audience_id: AUDIENCE_ID_PROPERTY,
      custom_audience: CUSTOM_AUDIENCE_PROPERTY,
      refresh: {
        type: "boolean",
        description: "Re-upload both lists now. Default false."
      }
    },
    required: []
  }
};

// ── ads_create_campaign ────────────────────────────────────────────

const CONVERSATION_UNAVAILABLE =
  "Conversation ads aren't available from this Letterdrop version yet. Use a message campaign (one message with a lead form) instead, or try again after the next Letterdrop update.";
const CONVERSATION_GOALS = [
  "leads",
  "website_visits",
  "brand_awareness",
  "engagement",
  "website_conversions"
] as const;
const GOAL_UNAVAILABLE =
  "This Letterdrop version makes conversation campaigns with goal leads or website_visits only. Use one of those, or try again after the next Letterdrop update.";

// The ad platform's standard seniority and job function IDs. Tools take the
// names, so no platform-specific ID format appears in a tool description.
export const SENIORITY_IDS: Record<string, number> = {
  Unpaid: 1,
  Training: 2,
  Entry: 3,
  Senior: 4,
  Manager: 5,
  Director: 6,
  VP: 7,
  CXO: 8,
  Partner: 9,
  Owner: 10
};
export const JOB_FUNCTION_IDS: Record<string, number> = {
  Accounting: 1,
  Administrative: 2,
  "Arts and Design": 3,
  "Business Development": 4,
  "Community and Social Services": 5,
  Consulting: 6,
  Education: 7,
  Engineering: 8,
  Entrepreneurship: 9,
  Finance: 10,
  "Healthcare Services": 11,
  "Human Resources": 12,
  "Information Technology": 13,
  Legal: 14,
  Marketing: 15,
  "Media and Communication": 16,
  "Military and Protective Services": 17,
  Operations: 18,
  "Product Management": 19,
  "Program and Project Management": 20,
  Purchasing: 21,
  "Quality Assurance": 22,
  "Real Estate": 23,
  Research: 24,
  Sales: 25,
  "Customer Success and Support": 26
};
// Location IDs for the most common countries, keyed by name. Any other
// location the caller already has an ID for is passed through unchanged.
export const LOCATION_IDS: Record<string, number> = {
  "United States": 103644278,
  "United Kingdom": 101165590,
  Canada: 101174742,
  Australia: 101452733,
  India: 102713980,
  Germany: 101282230,
  France: 105015875,
  Netherlands: 102890719,
  Ireland: 104738515,
  Singapore: 102454443
};
const PLATFORM_ID_PREFIX = "urn:li";

/**
 * Names (any case) become the ad platform's IDs; anything else, such as an ID
 * the caller already has, is passed through unchanged.
 */
export function toPlatformTargetingIds(
  values: string[] | undefined,
  idsByName: Record<string, number>,
  facet: "seniority" | "function" | "geo"
): string[] | undefined {
  if (!values) return values;
  const idsByLowerName = new Map(
    Object.entries(idsByName).map(([name, id]) => [name.toLowerCase(), id])
  );
  return values.map((value) => {
    const id = idsByLowerName.get(value.trim().toLowerCase());
    return id === undefined ? value : `${PLATFORM_ID_PREFIX}:${facet}:${id}`;
  });
}

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "YYYY-MM-DD");
const bidSchema = {
  bid_strategy: z.enum(["automated", "manual"]).optional(),
  bid_amount: z.number().positive().optional(),
  start_date: day.optional()
};
const BID_PROPERTIES = {
  bid_strategy: {
    type: "string",
    enum: ["automated", "manual"],
    description:
      "automated (the default for new campaigns): the ad platform bids for the most results within the daily budget. manual: you set bid_amount. Recommend automated unless the user wants a fixed bid."
  },
  bid_amount: {
    type: "number",
    description:
      "manual only: the most to pay per send (message and conversation ads) or per click (display), in the ad account's currency. Leave it out with manual to use the ad platform's suggested bid. The reply's `bid.suggested` gives the range; `warnings` flag a bid above half the daily budget."
  },
  start_date: {
    type: "string",
    description:
      "First day it can run, YYYY-MM-DD (UTC). Default: now. A past date means now."
  }
};
const BIDS_UNAVAILABLE =
  "Bids and dates can't be set from this Letterdrop version yet. Leave out bid_strategy, bid_amount, start_date and end_date, or try again after the next Letterdrop update.";
const usesBidFields = (args: Record<string, unknown>) =>
  ["bid_strategy", "bid_amount", "start_date", "end_date"].some(
    (key) => args[key] !== undefined
  );
const refusedBidFields = (error: unknown) =>
  /unrecognized parameter\(s\):[^;]*\b(bid_strategy|bid_amount|start_date|end_date)\b/.test(
    errorMessage(error)
  );

// Total budget and targeting edits.
const TOTAL_BUDGET_PROPERTY = {
  type: "number",
  description:
    "The most the campaign spends in all (lifetime), in the ad account's currency; at least the daily budget. Default: none (the daily budget and end date limit spend). Ask the user whether they want one."
};
const targetingSchema = {
  seniorities: z.array(z.string()).optional(),
  job_functions: z.array(z.string()).optional(),
  locations: z.array(z.string()).optional(),
  job_titles: z.array(z.string()).optional(),
  use_buyer_titles: z.boolean().optional()
};
const targetingBody = (args: {
  seniorities?: string[];
  job_functions?: string[];
  locations?: string[];
}) => ({
  seniorities: toPlatformTargetingIds(
    args.seniorities,
    SENIORITY_IDS,
    "seniority"
  ),
  job_functions: toPlatformTargetingIds(
    args.job_functions,
    JOB_FUNCTION_IDS,
    "function"
  ),
  locations: toPlatformTargetingIds(args.locations, LOCATION_IDS, "geo")
});
const TARGETING_PROPERTIES = {
  seniorities: {
    type: "array",
    items: { type: "string" },
    description: `Seniority levels to narrow to, by name: ${Object.keys(SENIORITY_IDS).join(", ")}.`
  },
  job_functions: {
    type: "array",
    items: { type: "string" },
    description: `Job functions to narrow to, by name: ${Object.keys(JOB_FUNCTION_IDS).join(", ")}.`
  },
  locations: {
    type: "array",
    items: { type: "string" },
    description: `Countries to target, by name: ${Object.keys(LOCATION_IDS).join(", ")}. Anything else must be a location ID the user gave you, passed as given. Default: United States.`
  },
  job_titles: {
    type: "array",
    items: { type: "string" },
    description:
      'Job titles to target, by name ("VP Marketing"), only when the user asks for titles, and without seniorities or job_functions: the ad platform cannot combine them. Each is looked up on the ad platform (exact match, else the closest); `unmatched_titles` lists ones with no match.'
  },
  use_buyer_titles: {
    type: "boolean",
    description:
      "true targets the Knowledge Base's buyer titles as job titles (each title keyword becomes the ad platform's titles containing it, up to 8 each, without junior ones). Don't pass seniorities or job_functions with it: the ad platform can't combine them with job titles, and an update removes the campaign's. Only when the user asks to target the buyer titles: the default uses seniorities and job functions. Show the user the titles picked (`targeting.job_titles`): a keyword can match titles from another field."
  }
};
const NEW_CAMPAIGN_FIELDS_UNAVAILABLE =
  "total_budget, job titles and targeting changes aren't available from this Letterdrop version yet. Leave them out, or try again after the next Letterdrop update.";
const refusedNewCampaignFields = (error: unknown) =>
  /unrecognized parameter\(s\):[^;]*\b(total_budget|targeting_mode|seniorities|job_functions|locations|job_titles|use_buyer_titles)\b/.test(
    errorMessage(error)
  );

export const AdsCreateCampaignSchema = z.object({
  ad_account_urn: adAccountUrn,
  type: z.enum(["display", "message", "conversation"]),
  goal: z.enum(CONVERSATION_GOALS).optional(),
  name: z.string().optional(),
  audience,
  audience_id: audienceId,
  sender: z.string().optional(),
  daily_budget: z.number(),
  total_budget: z.number().positive().optional(),
  ...bidSchema,
  end_date: day.optional(),
  ...targetingSchema
});

export async function handleAdsCreateCampaign(
  client: LetterboxClient,
  args: z.infer<typeof AdsCreateCampaignSchema>
): Promise<string> {
  const body = withoutUndefined({ ...args, ...targetingBody(args) });
  try {
    return json(await client.writeAdsApiV2("post", "/ads/campaigns", body));
  } catch (error) {
    if (args.audience_id && refusedCustomAudience(error)) {
      throw new Error(CUSTOM_AUDIENCES_UNAVAILABLE);
    }
    if (usesBidFields(args) && refusedBidFields(error)) {
      throw new Error(BIDS_UNAVAILABLE);
    }
    if (refusedNewCampaignFields(error)) {
      throw new Error(NEW_CAMPAIGN_FIELDS_UNAVAILABLE);
    }
    if (
      args.type === "conversation" &&
      /["']display["'] ?\| ?["']message["'](?! ?\| ?["']conversation)|unrecognized parameter\(s\):[^;]*\bgoal\b/.test(
        errorMessage(error)
      )
    ) {
      throw new Error(CONVERSATION_UNAVAILABLE);
    }
    if (
      args.goal &&
      /["']leads["'] ?\| ?["']website_visits["'](?! ?\|)/.test(
        errorMessage(error)
      )
    ) {
      throw new Error(GOAL_UNAVAILABLE);
    }
    // An older Letterdrop API doesn't take sender here: make the campaign
    // without it; ads_add_ad checks the sender instead.
    if (
      !args.sender ||
      !/unrecognized parameter\(s\):[^;]*\bsender\b/.test(errorMessage(error))
    ) {
      throw error;
    }
    const { sender: _sender, ...withoutSender } = body;
    const created = await client.writeAdsApiV2(
      "post",
      "/ads/campaigns",
      withoutSender
    );
    return json({
      ...created,
      sender: {
        name: args.sender,
        approved: null,
        note: "Not checked: this Letterdrop version checks the sender when the ad is added. Pass the same sender as message.sender to ads_add_ad."
      }
    });
  }
}

export const adsCreateCampaignTool = {
  name: "ads_create_campaign",
  description:
    "Create a DRAFT campaign (an ad set) in the Letterdrop Signals campaign group: display (single-image ad, website visits, automated CPC bidding), message (message ad with a lead form) or conversation (a message with reply buttons, each opening another message, a website or a lead form; `goal` leads needs a lead form button; website_visits, brand_awareness, engagement and website_conversions allow none. Use message for one call to action; conversation for a choice of paths, or a goal other than leads). It targets the Letterdrop audience (a list of companies), or the custom one in `audience_id`, narrowed by `seniorities`, `job_functions` and `locations` (by name), and always excludes the exclusion list; audience expansion and the Audience Network are off. Leave out both seniorities and job_functions to use the workspace's Knowledge Base buyers as decision-maker seniorities and job functions (`targeting_note` says so): always show the user what was set, from `targeting`. Only when the user asks to target the Knowledge Base's buyer titles, pass `use_buyer_titles: true` (or `job_titles` for titles they name) and leave out seniorities and job_functions, which the ad platform can't combine with job titles; send empty lists only if the user wants everyone at the companies, which `warnings` flags (a company list alone can be millions of people). Refused when the platform counts under 300 members (`audience_too_small`: widen the facets) or the daily budget is under 10. `total_budget` caps lifetime spend. A message campaign, or a conversation one with goal leads, first checks that the linked member can publish lead forms for the ad account (a test form, archived at once; a pass is kept 30 days): if not, nothing is made and `lead_form_cannot_publish` gives the reason and `fix` (an admin or Lead Gen Forms manager of the company page): pass it on. For a message or conversation campaign, ask the user who should send the ads and pass `sender`: the ad platform is asked whether they're approved. `sender.approved: false` means they aren't yet; the draft campaign is still made, and `sender.campaign_manager_url` and `sender.note` give the link to this campaign's ads and the steps to request them: pass those on, then run ads_add_ad once they've approved. The platform's API can't list approved senders or send the request. Bidding is automated unless you pass `bid_strategy: \"manual\"`; the reply's `bid` gives the strategy, any manual amount and the ad platform's suggested range, and `warnings` flag a bid that would buy few sends a day. Nothing spends until ads_update_campaign turns it on. Confirm the budget, bidding and dates with the user first.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      type: {
        type: "string",
        enum: ["display", "message", "conversation"],
        description: "display, message or conversation"
      },
      goal: {
        type: "string",
        enum: [...CONVERSATION_GOALS],
        description:
          "conversation only, the campaign's objective. leads (default): at least one button opens a lead form. website_visits, brand_awareness, engagement or website_conversions: buttons open only messages and websites. website_conversions counts the conversions set up for the ad account in the ad platform. Can't be changed later: ask the user which they want."
      },
      name: {
        type: "string",
        description: "Campaign name, 100 characters at most"
      },
      audience: AUDIENCE_PROPERTY,
      audience_id: AUDIENCE_ID_PROPERTY,
      sender: {
        type: "string",
        description:
          "message and conversation only: who the ads come from, as the user named them: their name, profile link, or the ad platform's member ID. Checked with the ad platform; the response says whether they're approved."
      },
      daily_budget: {
        type: "number",
        description: "Daily budget in the ad account's currency, at least 10."
      },
      total_budget: TOTAL_BUDGET_PROPERTY,
      ...BID_PROPERTIES,
      end_date: {
        type: "string",
        description:
          "Last day it runs, YYYY-MM-DD (UTC), inclusive. Default: no end."
      },
      ...TARGETING_PROPERTIES
    },
    required: ["type", "daily_budget"]
  }
};

// ── ads_add_ad ─────────────────────────────────────────────────────

const displayAd = z.object({
  intro_text: z.string(),
  headline: z.string(),
  image_url: z.string(),
  landing_url: z.string(),
  call_to_action: z.string().optional()
});
const messageAd = z.object({
  sender: z.string().optional(),
  subject: z.string(),
  body: z.string(),
  call_to_action: z.string(),
  form_button: z.string().optional(),
  footer: z.string().optional(),
  form: z.object({
    headline: z.string(),
    description: z.string().optional(),
    privacy_policy_url: z.string(),
    legal_disclaimer: z.string().optional(),
    fields: z.array(z.string()).optional(),
    thank_you_message: z.string().optional(),
    thank_you_url: z.string()
  })
});

const conversationAd = z.object({
  sender: z.string().optional(),
  subject: z.string(),
  messages: z
    .array(
      z.object({
        id: z.string(),
        text: z.string(),
        buttons: z.array(
          z.object({
            text: z.string(),
            action: z.enum(["next", "website", "form"]),
            next: z.string().optional(),
            url: z.string().optional()
          })
        )
      })
    )
    .min(1),
  first_message: z.string().optional(),
  form: messageAd.shape.form.optional(),
  form_button: z.string().optional()
});

export const AdsAddAdSchema = z
  .object({
    ad_account_urn: adAccountUrn,
    campaign_id: z.string(),
    display: displayAd.optional(),
    message: messageAd.optional(),
    conversation: conversationAd.optional()
  })
  .refine(
    (value) =>
      [value.display, value.message, value.conversation].filter(Boolean)
        .length === 1,
    {
      message:
        "Send one of display, message or conversation, matching the campaign's type"
    }
  );

export async function handleAdsAddAd(
  client: LetterboxClient,
  args: z.infer<typeof AdsAddAdSchema>
): Promise<string> {
  const { campaign_id: campaignId, ...body } = args;
  try {
    return json(
      await client.writeAdsApiV2(
        "post",
        `/ads/campaigns/${encodeURIComponent(campaignId)}/ads`,
        withoutUndefined(body)
      )
    );
  } catch (error) {
    if (
      args.conversation &&
      /unrecognized parameter\(s\):[^;]*\bconversation\b/.test(
        errorMessage(error)
      )
    ) {
      throw new Error(CONVERSATION_UNAVAILABLE);
    }
    // An older Letterdrop API takes no first_message: its first message is
    // the first in the list, so move it there and send the tree again.
    if (
      args.conversation?.first_message &&
      /unrecognized parameter\(s\):[^;]*\bfirst_message\b/.test(
        errorMessage(error)
      )
    ) {
      const { first_message: first, ...conversation } = args.conversation;
      const messages = [
        ...conversation.messages.filter((m) => m.id === first),
        ...conversation.messages.filter((m) => m.id !== first)
      ];
      return json(
        await client.writeAdsApiV2(
          "post",
          `/ads/campaigns/${encodeURIComponent(campaignId)}/ads`,
          withoutUndefined({
            ...body,
            conversation: { ...conversation, messages }
          })
        )
      );
    }
    // An older Letterdrop API needs message.sender on every message ad.
    if (
      args.message &&
      !args.message.sender &&
      /\bmessage\.sender:/.test(errorMessage(error))
    ) {
      throw new Error(
        "Pass message.sender: who the message comes from, as the user named them. Ask the user. (This Letterdrop version needs it on every message ad.)"
      );
    }
    throw error;
  }
}

export const adsAddAdTool = {
  name: "ads_add_ad",
  description:
    "Add a DRAFT ad to a campaign ads_create_campaign made. display: the image runs as the ad account's company page (needs `image_ads_allowed` and a page role: Super admin, Content admin or Sponsored Content Poster). message: the sender named in ads_create_campaign is used unless you pass another. The lead form needs `privacy_policy_url` and `thank_you_url`: suggest the ones in ads_status `lead_form_links` (or, with none, search the web for the company's privacy policy page), and ask the user to confirm or change them every time; never use a link the user hasn't confirmed. Both must be https pages that load (`invalid_lead_form_link` otherwise). Creates the message, a lead form (published straight away) and the ad. If the ad platform won't publish the form, nothing is made and `lead_form_cannot_publish` gives the reason and the fix (the person who linked the ad account needs to be an admin or Lead Gen Forms manager of the ad account's company page): pass that on. The sender must be approved for the ad account. `sender_not_found` lists the known senders and account members to choose from. `sender_not_approved` gives the campaign's ad-platform link, the steps to request the sender, and `ad_details` the user can fill in there; pass them on to the user. conversation: a tree of messages, starting at `first_message` (default: the first in the list); each button opens another message (`next` with its id), a website (`url`) or the lead form (`form`, which then needs `conversation.form`, its links confirmed as above). The ad platform allows one lead form per conversation: every form button opens the same one. A goal leads campaign needs at least one form button; the other goals take none. At most 25 messages (the form counts as one), 500 characters each, 1 to 5 buttons of 25 characters, no loops, every message reached by a button. The ad platform adds a \"Not interested\" button to the first message itself: don't add one. Personalization fields, filled in per person: %FIRSTNAME%, %LASTNAME%, %FULLNAME%, %COMPANYNAME%, %JOBTITLE%, %INDUSTRY% (first name and company name work best), in a message ad's subject and body and a conversation's subject and message text, never in buttons; anything else would be sent word for word, so it's refused (`invalid_personalization` for a message ad), and a message ad's `warnings` flag a subject that may pass 60 characters once filled in. Preview a draft with ads_send_test; change one later with ads_update_ad. Editing a message ad in the ad platform's campaign manager instead: its Save stays off until the call-to-action landing page URL box has a link. Any link works (the company's website): an ad with a lead form doesn't use it, and its button still opens the form. The whole tree is checked first (`invalid_conversation` lists every problem), and the sender is checked before anything is made. Once made, a conversation can't be changed or deleted on the ad platform: draft the whole tree with the user, show it as an outline, and get their go first; a change means adding a new ad. Only campaigns in the Letterdrop Signals group. Show the user the copy before calling it.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      campaign_id: {
        type: "string",
        description: "campaign_id from ads_create_campaign"
      },
      display: {
        type: "object",
        description: "For a display campaign.",
        properties: {
          intro_text: {
            type: "string",
            description:
              "Text above the image, 600 characters at most; past 150 it is cut off behind 'see more'"
          },
          headline: {
            type: "string",
            description:
              "Headline under the image, 200 characters at most; past 70 it may be cut off"
          },
          image_url: {
            type: "string",
            description:
              "Public https link to a PNG, JPG or GIF under 5 MB; 1200x627 recommended"
          },
          landing_url: {
            type: "string",
            description: "https page the ad opens"
          },
          call_to_action: {
            type: "string",
            enum: [
              "LEARN_MORE",
              "DOWNLOAD",
              "SIGN_UP",
              "REGISTER",
              "REQUEST_DEMO",
              "SUBSCRIBE",
              "APPLY",
              "JOIN",
              "ATTEND"
            ],
            description: "Button label. Default LEARN_MORE."
          }
        },
        required: ["intro_text", "headline", "image_url", "landing_url"]
      },
      message: {
        type: "object",
        description: "For a message campaign.",
        properties: {
          sender: {
            type: "string",
            description:
              "Who the message comes from, as the user named them: their name, profile link, or the ad platform's member ID. Default: the sender named in ads_create_campaign. Looked up in the senders of the ad account's message ads first, then its members."
          },
          subject: {
            type: "string",
            description: "Subject, 60 characters at most"
          },
          body: {
            type: "string",
            description:
              "Plain text, about 8,000 characters at most (counted once formatted: each paragraph adds 7); blank lines separate paragraphs"
          },
          call_to_action: {
            type: "string",
            description:
              "Button text that opens the form, 20 characters at most (the ad platform's API limit)"
          },
          form_button: {
            type: "string",
            enum: [
              "LEARN_MORE",
              "DOWNLOAD",
              "SIGN_UP",
              "REGISTER",
              "REQUEST_DEMO",
              "SUBSCRIBE",
              "APPLY",
              "JOIN",
              "ATTEND",
              "UNLOCK_FULL_DOCUMENT",
              "VIEW_QUOTE",
              "SEE_MORE"
            ],
            description: "The ad's lead button label. Default LEARN_MORE."
          },
          footer: {
            type: "string",
            description:
              "Optional terms shown under the message, 20,000 characters at most"
          },
          form: {
            type: "object",
            properties: {
              headline: {
                type: "string",
                description: "Form headline, 60 characters at most"
              },
              description: { type: "string" },
              privacy_policy_url: {
                type: "string",
                description:
                  "https link to the company's privacy policy, confirmed by the user"
              },
              legal_disclaimer: { type: "string" },
              fields: {
                type: "array",
                items: { type: "string" },
                description:
                  "Prefilled fields to ask for. Default FIRST_NAME, LAST_NAME, WORK_EMAIL, COMPANY_NAME, JOB_TITLE. Also EMAIL, PHONE_NUMBER, WORK_PHONE_NUMBER, JOB_FUNCTION, SENIORITY, COMPANY_SIZE, INDUSTRY, CITY, STATE, COUNTRY, ZIP_CODE."
              },
              thank_you_message: { type: "string" },
              thank_you_url: {
                type: "string",
                description:
                  "https page shown after the form is sent, confirmed by the user"
              }
            },
            required: ["headline", "privacy_policy_url", "thank_you_url"]
          }
        },
        required: ["subject", "body", "call_to_action", "form"]
      },
      conversation: {
        type: "object",
        description: "For a conversation campaign.",
        properties: {
          sender: {
            type: "string",
            description:
              "Who the messages come from, as the user named them. Default: the sender named in ads_create_campaign."
          },
          subject: {
            type: "string",
            description: "Subject, 60 characters at most"
          },
          messages: {
            type: "array",
            description:
              "At most 25 with the form counted as one. The first in the list is shown first unless first_message names another.",
            items: {
              type: "object",
              properties: {
                id: {
                  type: "string",
                  description:
                    "Your short name for the message (letters, digits, _ or -), used by buttons' next"
                },
                text: {
                  type: "string",
                  description:
                    "Message text, 500 characters at most. Personalization fields such as %FIRSTNAME% and %COMPANYNAME% are filled in."
                },
                buttons: {
                  type: "array",
                  description: "1 to 5 reply buttons",
                  items: {
                    type: "object",
                    properties: {
                      text: {
                        type: "string",
                        description:
                          "Button text, 25 characters at most, no personalization"
                      },
                      action: {
                        type: "string",
                        enum: ["next", "website", "form"],
                        description:
                          "next: opens the message named in next. website: opens url. form: opens the lead form."
                      },
                      next: {
                        type: "string",
                        description:
                          "action next: the id of the message it opens"
                      },
                      url: {
                        type: "string",
                        description: "action website: https page it opens"
                      }
                    },
                    required: ["text", "action"]
                  }
                }
              },
              required: ["id", "text", "buttons"]
            }
          },
          first_message: {
            type: "string",
            description:
              "The id of the message people see first. Default: the first in messages."
          },
          form: {
            description:
              "The lead form every form button opens (one per conversation). Leave out when no button opens it.",
            type: "object",
            properties: {
              headline: {
                type: "string",
                description: "Form headline, 60 characters at most"
              },
              description: { type: "string" },
              privacy_policy_url: {
                type: "string",
                description:
                  "https link to the company's privacy policy, confirmed by the user"
              },
              legal_disclaimer: { type: "string" },
              fields: {
                type: "array",
                items: { type: "string" },
                description:
                  "Prefilled fields to ask for. Default FIRST_NAME, LAST_NAME, WORK_EMAIL, COMPANY_NAME, JOB_TITLE. Also EMAIL, PHONE_NUMBER, WORK_PHONE_NUMBER, JOB_FUNCTION, SENIORITY, COMPANY_SIZE, INDUSTRY, CITY, STATE, COUNTRY, ZIP_CODE."
              },
              thank_you_message: { type: "string" },
              thank_you_url: {
                type: "string",
                description:
                  "https page shown after the form is sent, confirmed by the user"
              }
            },
            required: ["headline", "privacy_policy_url", "thank_you_url"]
          },
          form_button: {
            type: "string",
            enum: [
              "LEARN_MORE",
              "DOWNLOAD",
              "SIGN_UP",
              "REGISTER",
              "REQUEST_DEMO",
              "SUBSCRIBE",
              "APPLY",
              "JOIN",
              "ATTEND",
              "UNLOCK_FULL_DOCUMENT",
              "VIEW_QUOTE",
              "SEE_MORE"
            ],
            description: "The ad's lead button label. Default LEARN_MORE."
          }
        },
        required: ["subject", "messages"]
      }
    },
    required: ["campaign_id"]
  }
};

// ── ads_update_campaign ────────────────────────────────────────────

export const AdsUpdateCampaignSchema = z.object({
  ad_account_urn: adAccountUrn,
  campaign_id: z.string(),
  daily_budget: z.number().optional(),
  total_budget: z.number().positive().nullable().optional(),
  status: z.enum(["ACTIVE", "PAUSED"]).optional(),
  confirm: z.boolean().optional(),
  ...bidSchema,
  end_date: day.nullable().optional(),
  ...targetingSchema,
  targeting_mode: z.enum(["replace", "add"]).optional()
});

export async function handleAdsUpdateCampaign(
  client: LetterboxClient,
  args: z.infer<typeof AdsUpdateCampaignSchema>
): Promise<string> {
  const { campaign_id: campaignId, ...body } = args;
  try {
    return json(
      await client.writeAdsApiV2(
        "patch",
        `/ads/campaigns/${encodeURIComponent(campaignId)}`,
        withoutUndefined({ ...body, ...targetingBody(body) })
      )
    );
  } catch (error) {
    if (usesBidFields(args) && refusedBidFields(error)) {
      throw new Error(BIDS_UNAVAILABLE);
    }
    if (refusedNewCampaignFields(error)) {
      throw new Error(NEW_CAMPAIGN_FIELDS_UNAVAILABLE);
    }
    throw error;
  }
}

export const adsUpdateCampaignTool = {
  name: "ads_update_campaign",
  description:
    "Change a Letterdrop campaign's daily budget (at least 10), total budget (`total_budget`; null removes it), bidding (bid_strategy, bid_amount), dates (start_date, end_date) or targeting (`seniorities`, `job_functions`, `locations` by name, `job_titles` or `use_buyer_titles` only when the user asks for titles, which replace the campaign's seniorities and job functions because the ad platform can't combine them; to go back, send `job_titles: []` with the seniorities or job functions; `targeting_mode` replace (default) sets each list you pass, [] removes seniorities or job functions, add adds to them, but can't add job titles to a campaign with seniorities or job functions: tell the user those filters go, then send the titles with replace; checked against the 300-member minimum first, and the reply's `targeting` and `audience_count` show the result), or turn it on (ACTIVE) or off (PAUSED). Confirm budget, bid and targeting changes with the user first; on a campaign that is already on, a new budget or bid also needs confirm: true (refused with `confirmation_required` otherwise), sent only after the user agreed to the new value. ACTIVE starts spending real money: ask the user to confirm in this conversation, then send confirm: true. Turning on also turns on the Letterdrop Signals campaign group, moves a start date that has passed to now, publishes the ads' lead forms and turns on the campaign's draft ads; `ads` lists each one (`turned_on`, or `error`, with `fix` when the lead form can't be published: `lead_form_fix` repeats it; pass it on) and `ads_note` says they go through the ad platform's review (usually within 24 hours) before serving. It's refused with `exclusions_not_ready` while the exclusion list is still matching, so the ads can't reach customers or open deals; tell the user and try later. Only campaigns in that group.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      campaign_id: {
        type: "string",
        description: "campaign_id from ads_create_campaign"
      },
      daily_budget: {
        type: "number",
        description: "New daily budget, at least 10"
      },
      total_budget: {
        type: ["number", "null"],
        description:
          "New lifetime budget, at least the daily budget; null removes it."
      },
      ...TARGETING_PROPERTIES,
      targeting_mode: {
        type: "string",
        enum: ["replace", "add"],
        description:
          "replace (default): each list you pass becomes the campaign's ([] removes seniorities or job functions). add: adds to the current values. Lists you leave out stay."
      },
      status: {
        type: "string",
        enum: ["ACTIVE", "PAUSED"],
        description: "ACTIVE needs confirm: true"
      },
      confirm: {
        type: "boolean",
        description:
          "true only after the user confirmed turning the campaign on, or the new budget or bid of a campaign that is already on"
      },
      ...BID_PROPERTIES,
      end_date: {
        type: ["string", "null"],
        description:
          "Last day it runs, YYYY-MM-DD (UTC), inclusive; null removes the end."
      }
    },
    required: ["campaign_id"]
  }
};

// ── one ad: ads_update_ad, ads_remove_ad, ads_send_test ─────────────

const AD_PROPERTIES = {
  ad_account_urn: AD_ACCOUNT_PROPERTY,
  campaign_id: {
    type: "string",
    description: "campaign_id of the ad's campaign"
  },
  creative_urn: {
    type: "string",
    description:
      "The ad's ID (`creative_urn`) from ads_add_ad or ads_status with include_ads."
  }
};
const adSchema = {
  ad_account_urn: adAccountUrn,
  campaign_id: z.string(),
  creative_urn: z.string()
};
const adPath = (campaignId: string, creativeUrn: string) =>
  `/ads/campaigns/${encodeURIComponent(campaignId)}/ads/${encodeURIComponent(
    creativeUrn
  )}`;
const AD_TOOLS_UNAVAILABLE =
  "Changing, removing or test-sending an ad isn't available from this Letterdrop version yet. Ask the user to do it in the ad platform's campaign manager for now, or try again after the next Letterdrop update.";
async function writeAd(
  client: LetterboxClient,
  method: "post" | "patch",
  path: string,
  body: Record<string, unknown>
): Promise<string> {
  try {
    return json(await client.writeAdsApiV2(method, path, body));
  } catch (error) {
    if (
      /No route (POST|PATCH) \S*\/ads\/campaigns\/\S+\/ads\//.test(
        errorMessage(error)
      )
    ) {
      throw new Error(AD_TOOLS_UNAVAILABLE);
    }
    throw error;
  }
}

export const AdsUpdateAdSchema = z.object({
  ...adSchema,
  subject: z.string().optional(),
  body: z.string().optional(),
  call_to_action: z.string().optional(),
  footer: z.string().optional(),
  sender: z.string().optional(),
  form_button: z
    .enum([
      "LEARN_MORE",
      "DOWNLOAD",
      "SIGN_UP",
      "REGISTER",
      "REQUEST_DEMO",
      "SUBSCRIBE",
      "APPLY",
      "JOIN",
      "ATTEND",
      "UNLOCK_FULL_DOCUMENT",
      "VIEW_QUOTE",
      "SEE_MORE"
    ])
    .optional(),
  form: messageAd.shape.form.optional(),
  conversation: conversationAd.optional(),
  display: displayAd.optional(),
  confirm: z.boolean().optional()
});

export async function handleAdsUpdateAd(
  client: LetterboxClient,
  args: z.infer<typeof AdsUpdateAdSchema>
): Promise<string> {
  const { campaign_id: campaignId, creative_urn: creativeUrn, ...body } = args;
  return writeAd(
    client,
    "patch",
    adPath(campaignId, creativeUrn),
    withoutUndefined(body)
  );
}

export const adsUpdateAdTool = {
  name: "ads_update_ad",
  description:
    "Change a message ad's subject, body, button text (call_to_action), footer, sender or lead form button. Pass only what changes. A draft is edited in place (`changed: \"edited\"`). The ad platform doesn't allow editing an ad once it's past draft, so such an ad is replaced (`changed: \"replaced\"`): a new ad with the changes, the same sender and lead form, then the old one removed; the reply's `note` says so, tell the user. Replacing a live ad puts the new one through the ad platform's review before it serves, and needs `confirm: true` after the user agreed. Same personalization fields as ads_add_ad. `form`: a new lead form for the ad (same fields and confirmed links as ads_add_ad); the reply's `lead_form_urn` is the new one. A conversation or display ad can't be changed piece by piece: pass the whole new `conversation` or `display` (as in ads_add_ad) and the ad is replaced in one step, with the same `confirm` rule for a live one; a conversation made on the ad platform can't be changed or deleted, so the new ad gets a new one. Editing a message ad in the ad platform's campaign manager instead: its Save stays off until the call-to-action landing page URL box has a link. Any link works (the company's website): an ad with a lead form doesn't use it, and its button still opens the form. Show the user the new copy and confirm it before calling.",
  inputSchema: {
    type: "object",
    properties: {
      ...AD_PROPERTIES,
      subject: {
        type: "string",
        description: "New subject, 60 characters at most"
      },
      body: { type: "string", description: "New body, plain text" },
      call_to_action: {
        type: "string",
        description:
          "New text of the button that opens the form, 20 characters at most"
      },
      footer: { type: "string", description: "New footer" },
      sender: {
        type: "string",
        description:
          "New sender: name or profile link; must be approved for the ad account"
      },
      form_button: {
        type: "string",
        enum: [
          "LEARN_MORE",
          "DOWNLOAD",
          "SIGN_UP",
          "REGISTER",
          "REQUEST_DEMO",
          "SUBSCRIBE",
          "APPLY",
          "JOIN",
          "ATTEND",
          "UNLOCK_FULL_DOCUMENT",
          "VIEW_QUOTE",
          "SEE_MORE"
        ],
        description: "New lead form button label"
      },
      form: {
        ...adsAddAdTool.inputSchema.properties.message.properties.form,
        description:
          "A new lead form for a message ad, replacing its current one; links confirmed by the user as in ads_add_ad"
      },
      conversation: {
        ...adsAddAdTool.inputSchema.properties.conversation,
        description:
          "For a conversation ad: the whole new tree, as in ads_add_ad. The ad is replaced by one with it."
      },
      display: {
        ...adsAddAdTool.inputSchema.properties.display,
        description:
          "For a display ad: the whole new ad, as in ads_add_ad. The ad is replaced by one with it."
      },
      confirm: {
        type: "boolean",
        description: "true only after the user agreed to replace a live ad"
      }
    },
    required: ["campaign_id", "creative_urn"]
  }
};

export const AdsRemoveAdSchema = z.object({
  ...adSchema,
  action: z.enum(["pause", "resume", "archive", "remove"]),
  confirm: z.boolean()
});

export async function handleAdsRemoveAd(
  client: LetterboxClient,
  args: z.infer<typeof AdsRemoveAdSchema>
): Promise<string> {
  return writeAd(
    client,
    "post",
    `${adPath(args.campaign_id, args.creative_urn)}/status`,
    withoutUndefined({
      ad_account_urn: args.ad_account_urn,
      action: args.action,
      confirm: args.confirm
    })
  );
}

export const adsRemoveAdTool = {
  name: "ads_remove_ad",
  description:
    "Pause, resume, archive or remove one ad (`action`, required: say which the user asked for). Ask the user to confirm first, then send confirm: true. remove deletes a draft outright; any other ad stops serving and stays only in the ad platform's reporting. pause stops a live ad; resume turns it back on and spends; archive files it away. A draft can't be paused or archived (the ad platform does that only for reviewed ads): remove it instead.",
  inputSchema: {
    type: "object",
    properties: {
      ...AD_PROPERTIES,
      action: {
        type: "string",
        enum: ["pause", "resume", "archive", "remove"],
        description: "remove can't be undone"
      },
      confirm: {
        type: "boolean",
        description: "true only after the user confirmed"
      }
    },
    required: ["campaign_id", "creative_urn", "action", "confirm"]
  }
};

export const AdsSendTestSchema = z.object(adSchema);

export async function handleAdsSendTest(
  client: LetterboxClient,
  args: z.infer<typeof AdsSendTestSchema>
): Promise<string> {
  return writeAd(
    client,
    "post",
    `${adPath(args.campaign_id, args.creative_urn)}/test`,
    withoutUndefined({ ad_account_urn: args.ad_account_urn })
  );
}

export const adsSendTestTool = {
  name: "ads_send_test",
  description:
    "Send a test of a draft message or conversation ad, to preview it before turning the campaign on. The ad platform sends it only to the person who linked the ad account to Letterdrop (`sent_to` names them), in their inbox on the professional network, from the ad's sender with the personalization filled in for them; it can't go to anyone else. Tell the user who will get it before calling. Drafts only.",
  inputSchema: {
    type: "object",
    properties: AD_PROPERTIES,
    required: ["campaign_id", "creative_urn"]
  }
};
// ── ads_cleanup_lead_forms ──────────────────────────────────────────

export const AdsCleanupLeadFormsSchema = z.object({
  ad_account_urn: adAccountUrn,
  confirm: z.boolean().optional(),
  form_ids: z.array(z.string()).optional()
});

const CLEANUP_UNAVAILABLE =
  "Cleaning up lead forms isn't available from this Letterdrop version yet. The user can archive unused lead forms in the ad platform's campaign manager (account assets, lead gen forms).";

export async function handleAdsCleanupLeadForms(
  client: LetterboxClient,
  args: z.infer<typeof AdsCleanupLeadFormsSchema>
): Promise<string> {
  try {
    return json(
      await client.writeAdsApiV2(
        "post",
        "/ads/lead-forms/cleanup",
        withoutUndefined({ ...args })
      )
    );
  } catch (error) {
    if (
      /No route POST \S*\/ads\/lead-forms\/cleanup/.test(errorMessage(error))
    ) {
      throw new Error(CLEANUP_UNAVAILABLE);
    }
    throw error;
  }
}

export const adsCleanupLeadFormsTool = {
  name: "ads_cleanup_lead_forms",
  description:
    "Find the ad account's lead forms that no ad uses (left behind by ads that failed after their form was made) and archive them. Without confirm it only lists them (`orphan_forms`, each with its `state`): show the user, then, once they agree, call again with confirm: true, which archives the DRAFT ones (or `form_ids` for some). A PUBLISHED one is archived only when named in `form_ids`: it may have been made in the ad platform for an ad still to come, so ask the user about each. Draft forms never collected leads, so nothing is lost.",
  inputSchema: {
    type: "object",
    properties: {
      ad_account_urn: AD_ACCOUNT_PROPERTY,
      confirm: {
        type: "boolean",
        description: "true archives them, only after the user agreed"
      },
      form_ids: {
        type: "array",
        items: { type: "string" },
        description: "Only these `form_id`s from the listing"
      }
    },
    required: []
  }
};
