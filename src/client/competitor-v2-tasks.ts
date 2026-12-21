/**
 * The reasoning behind the task-oriented competitor tools
 * (prioritize_accounts, find_accounts, get_account_brief, whats_changed,
 * get_roi_report, export_audience, update_account, describe_fields).
 *
 * These tools speak the published v2 API's own field names and values
 * (account_id, account_priority "High", …): no MCP-only dialect. Everything
 * here is a pure function over v2 rows so it can be tested without HTTP; the
 * tools do the reads. People are the exception to "the API's own names":
 * they are published with business contact details only, in the naming of
 * ./business-contact.ts.
 *
 * The point of the module is that meaning is computed here, once, instead of
 * being left to the agent: which accounts to leave out and why, how urgent the
 * rest are, a plain-language "why now", and periods and sample sizes on every
 * number.
 */
import { z } from "zod";
import type { QueryPairs } from "./api-v2-query.js";
import {
  normalizeAttributionLabelCounts,
  normalizeAttributionValue,
  normalizeAttributionValues
} from "./attribution-labels.js";
import {
  businessEmailOf,
  neutralChannelLabel,
  profileUrlOf,
  recommendedChannelsOf
} from "./business-contact.js";

export type Row = Record<string, any>;

// ── Filters (v2 names) ──────────────────────────────────────────────────────

export const V2_PRIORITIES = ["High", "Medium", "Low", "Nurture"] as const;
export const V2_STAGES = [
  "Aware of Competitor",
  "Prospecting",
  "Early Stage",
  "Late Stage",
  "Historical"
] as const;
export const V2_PRESETS = [
  "pilot_list",
  "advertising_list",
  "capacity_outbound_list",
  "sell_now",
  "marketing",
  "customers_at_risk",
  "competitive_deals"
] as const;
// Renamed-label vocabulary; the client sends X-Letterdrop-Attribution-Labels:
// current, and every read still runs through ./attribution-labels.ts.
export const V2_OUTREACH_ATTRIBUTIONS = [
  "sourced_direct",
  "sourced_inbound",
  "influenced",
  "spotted_early",
  "heads_up",
  "not_attributed"
] as const;

const stringList = z.union([z.string(), z.array(z.string())]).optional();

/** The v2 dedicated filters every task tool accepts, by their v2 names. */
export const V2FilterShape = {
  search: z.string().optional(),
  account_vendors: stringList,
  account_vendor_cycle_stage: stringList,
  account_priority: z
    .union([z.enum(V2_PRIORITIES), z.array(z.enum(V2_PRIORITIES))])
    .optional(),
  account_icp_fit: z.boolean().optional(),
  account_viewed_ads: z.boolean().optional(),
  company_size: stringList,
  company_hq_country: stringList,
  crm_has_account: z.boolean().optional(),
  crm_is_customer: z.boolean().optional(),
  crm_has_opp: z.boolean().optional(),
  crm_latest_opp_stage: stringList,
  crm_account_owner_email: stringList,
  crm_account_owner_name: stringList,
  crm_latest_opp_owner_email: stringList,
  outreach_status: stringList,
  outreach_attribution: stringList,
  latest_signal_within_days: z.number().int().min(1).optional(),
  latest_signal_after: z.string().optional(),
  latest_signal_before: z.string().optional(),
  crm_custom_fields: z.record(z.string(), stringList).optional(),
  filter: z
    .record(
      z.string(),
      z.union([
        z.string(),
        z.number(),
        z.boolean(),
        z.record(z.string(), z.union([z.string(), z.number(), z.boolean()]))
      ])
    )
    .optional()
};

export const V2_FILTER_KEYS = Object.keys(V2FilterShape).filter(
  (key) => key !== "filter" && key !== "crm_custom_fields"
);

const listProperty = (description: string) => ({
  oneOf: [{ type: "string" }, { type: "array", items: { type: "string" } }],
  description
});

/** JSON Schema twin of V2FilterShape, for tools/list. */
export const V2_FILTER_JSON_SCHEMA: Record<string, unknown> = {
  search: { type: "string", description: "Company name or domain contains." },
  account_vendors: listProperty(
    "Names of vendors in your category (competitors), as describe_fields or list_vendors lists them."
  ),
  account_vendor_cycle_stage: listProperty(`Stages: ${V2_STAGES.join(", ")}.`),
  account_priority: {
    oneOf: [
      { type: "string", enum: [...V2_PRIORITIES] },
      { type: "array", items: { type: "string", enum: [...V2_PRIORITIES] } }
    ],
    description: "High, Medium, Low, Nurture."
  },
  account_icp_fit: { type: "boolean" },
  account_viewed_ads: { type: "boolean" },
  company_size: listProperty("e.g. 1001-5000."),
  company_hq_country: listProperty("ISO country code, e.g. US."),
  crm_has_account: { type: "boolean" },
  crm_is_customer: { type: "boolean" },
  crm_has_opp: { type: "boolean" },
  crm_latest_opp_stage: listProperty("CRM stage labels."),
  crm_account_owner_email: listProperty("CRM account owner email."),
  crm_account_owner_name: listProperty("CRM account owner name."),
  crm_latest_opp_owner_email: listProperty("Latest opportunity owner email."),
  outreach_status: listProperty(
    "not_reached_out, reached_out_after_signal, replied_after_signal, opportunity_created_after_signal."
  ),
  outreach_attribution: listProperty(V2_OUTREACH_ATTRIBUTIONS.join(", ")),
  latest_signal_within_days: { type: "number" },
  latest_signal_after: { type: "string", description: "YYYY-MM-DD" },
  latest_signal_before: { type: "string", description: "YYYY-MM-DD" },
  crm_custom_fields: {
    type: "object",
    description:
      'Custom CRM field values keyed "<crm>:<object>:<field>" (see describe_fields).'
  },
  filter: {
    type: "object",
    description:
      'Any account key: {"key": value} or {"key": {"gte": value}}. Operators eq, ne, contains, gt, gte, lt, lte, exists. Contact email and phone keys are not filterable.'
  }
};

export const asList = (value: unknown): string[] =>
  value === undefined || value === null || value === ""
    ? []
    : (Array.isArray(value) ? value : [value]).map((item) => String(item));

/**
 * Contact keys whose values the tools never return; filtering on them would
 * let repeated contains/eq calls rebuild a hidden address or number.
 */
export const UNFILTERABLE_CONTACT_KEYS = [
  "contacts.contact_work_email",
  "contact_work_email",
  "contacts.contact_phone_number",
  "contact_phone_number"
];

/** v2 query pairs for the dedicated filters, custom fields and filter[...]. */
export function toV2FilterPairs(input: Row = {}): QueryPairs {
  const pairs: QueryPairs = [];
  for (const key of V2_FILTER_KEYS) {
    // The API applies these two only in one direction (account_viewed_ads
    // true, crm_has_opp false) and ignores the other, so the other goes out
    // as the row filter that means the same thing.
    if (key === "account_viewed_ads" && input[key] === false) {
      pairs.push(["filter[account_viewed_ads]", "false"]);
      continue;
    }
    if (key === "crm_has_opp" && input[key] === true) {
      pairs.push(["filter[crm_latest_opp_stage][exists]", "true"]);
      continue;
    }
    const values =
      key === "outreach_attribution"
        ? normalizeAttributionValues(asList(input[key]))
        : asList(input[key]);
    values.forEach((value) => pairs.push([key, value]));
  }
  const blockedKeys = Object.keys((input.filter || {}) as Row).filter(
    (filterKey) => UNFILTERABLE_CONTACT_KEYS.includes(filterKey.trim())
  );
  if (blockedKeys.length) {
    throw new Error(
      `filter: ${blockedKeys.join(", ")} cannot be filtered on. Contact email addresses and phone numbers are not searchable through this connector; filter on contact_name, contact_job_title or account fields instead.`
    );
  }
  Object.entries((input.crm_custom_fields || {}) as Row).forEach(
    ([key, values]) =>
      asList(values).forEach((value) =>
        pairs.push([`crm_custom_fields[${key}]`, value])
      )
  );
  Object.entries((input.filter || {}) as Row).forEach(([key, condition]) => {
    if (condition && typeof condition === "object") {
      Object.entries(condition as Row).forEach(([op, value]) =>
        pairs.push([`filter[${key}][${op}]`, String(value)])
      );
    } else {
      pairs.push([`filter[${key}]`, String(condition)]);
    }
  });
  return pairs;
}

// ── Dates ───────────────────────────────────────────────────────────────────

const DAY_MS = 24 * 60 * 60 * 1000;

export function toDayMs(value: unknown): number | null {
  if (!value) return null;
  const text = String(value).slice(0, 10);
  const ms = Date.parse(`${text}T00:00:00.000Z`);
  return Number.isFinite(ms) ? ms : null;
}

export function todayIso(nowMs = Date.now()): string {
  return new Date(nowMs).toISOString().slice(0, 10);
}

export function addDaysIso(date: string, days: number): string {
  return new Date((toDayMs(date) as number) + days * DAY_MS)
    .toISOString()
    .slice(0, 10);
}

/** Whole days from `value` to today (positive = in the past). */
export function daysAgo(value: unknown, nowMs = Date.now()): number | null {
  const ms = toDayMs(value);
  const today = toDayMs(todayIso(nowMs)) as number;
  return ms === null ? null : Math.round((today - ms) / DAY_MS);
}

const MONTHS = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec"
];

export function formatDay(value: unknown, nowMs = Date.now()): string {
  const ms = toDayMs(value);
  if (ms === null) return "";
  const date = new Date(ms);
  const sameYear = date.getUTCFullYear() === new Date(nowMs).getUTCFullYear();
  return `${MONTHS[date.getUTCMonth()]} ${date.getUTCDate()}${sameYear ? "" : `, ${date.getUTCFullYear()}`}`;
}

const inWindow = (value: unknown, since?: string, until?: string) => {
  const ms = toDayMs(value);
  if (ms === null) return false;
  if (since && ms < (toDayMs(since) as number)) return false;
  if (until && ms > (toDayMs(until) as number)) return false;
  return true;
};

// ── Work status ─────────────────────────────────────────────────────────────

export const BEING_WORKED_DEFAULT_DAYS = 14;
export const RECENTLY_LOST_DEFAULT_DAYS = 60;

export const isClosedLostStage = (stage: unknown) =>
  /lost/i.test(String(stage || ""));
export const isClosedWonStage = (stage: unknown) =>
  /won/i.test(String(stage || ""));

/** Strip the " - Source: <url>" tail v2 puts on confirmed competitor/project. */
export const withoutSource = (value: unknown) =>
  String(value || "")
    .split(" - Source:")[0]
    .trim();

/**
 * What the team is doing with the account, in one value:
 * dismissed > claimed > customer > opportunity_open > in_outreach (outreach in
 * the last `beingWorkedDays`) > contacted (earlier outreach) > not_worked.
 */
export function toWorkStatus(
  account: Row,
  { beingWorkedDays = BEING_WORKED_DEFAULT_DAYS, nowMs = Date.now() } = {}
): string {
  if (account.account_dismissed_date) return "dismissed";
  if (account.account_claimed_by_email) return "claimed";
  if (account.crm_is_customer === true) return "customer";
  if (account.crm_has_open_opp === true) return "opportunity_open";
  const lastOutreach = daysAgo(account.outreach_last_date, nowMs);
  if (lastOutreach !== null && lastOutreach <= beingWorkedDays)
    return "in_outreach";
  if (account.outreach_started === true || lastOutreach !== null)
    return "contacted";
  return "not_worked";
}

// ── prioritize_accounts ─────────────────────────────────────────────────────

export type PrioritizeGoal = "outreach" | "advertising" | "nurture";

export interface PrioritizeOptions {
  goal: PrioritizeGoal;
  limit: number;
  peoplePerAccount?: number;
  since?: string;
  ownerEmail?: string;
  includeUnowned?: boolean;
  includeExcluded?: boolean;
  beingWorkedDays?: number;
  recentlyLostDays?: number;
  nowMs?: number;
}

/** Priority tiers best first; an unknown priority ranks after all of them. */
const PRIORITY_TIER_RANK: Record<string, number> = {
  High: 0,
  Medium: 1,
  Low: 2,
  Nurture: 3
};

export const priorityTierRank = (priority: unknown): number =>
  PRIORITY_TIER_RANK[String(priority || "")] ?? V2_PRIORITIES.length;

export const EXCLUSION_REASONS = [
  "customer",
  "being_worked",
  "recently_lost",
  "dismissed",
  "claimed_by_other",
  "owned_by_other",
  "no_change_since",
  "no_reason_to_rank"
] as const;

type ExclusionReason = (typeof EXCLUSION_REASONS)[number];

const EXCLUSIONS_BY_GOAL: Record<PrioritizeGoal, ExclusionReason[]> = {
  outreach: [
    "customer",
    "being_worked",
    "recently_lost",
    "dismissed",
    "claimed_by_other"
  ],
  advertising: ["customer", "dismissed"],
  nurture: ["customer", "being_worked", "dismissed", "claimed_by_other"]
};

const normalizedEmail = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase();

const signalContacts = (account: Row): Row[] =>
  (account.contacts || []).filter(
    (contact: Row) => contact.contact_type !== "Buying Committee"
  );

/** The account's triggers: why it could be worth a touch today. */
export function toTriggers(account: Row, nowMs = Date.now()): string[] {
  const triggers: string[] = [];
  const signalAge = daysAgo(account.latest_signal_date, nowMs);
  if (
    signalAge !== null &&
    signalAge <= 7 &&
    !account.account_signal_is_historic
  ) {
    triggers.push("new_signal_7d");
  }
  const optimal = daysAgo(account.account_optimal_outreach_date, nowMs);
  if (optimal !== null && Math.abs(optimal) <= 7)
    triggers.push("optimal_outreach_window");
  const renewal = daysAgo(account.account_estimated_renewal_date, nowMs);
  if (renewal !== null && renewal <= 0 && renewal >= -90)
    triggers.push("renewal_within_90d");
  if (account.account_confirmed_vendor) triggers.push("confirmed_competitor");
  if (account.account_confirmed_project) triggers.push("confirmed_project");
  if (account.account_evaluating_vendors_confirmed === true)
    triggers.push("evaluating_confirmed");
  const contactCount = Number(
    account.account_contact_count ?? signalContacts(account).length
  );
  if (contactCount >= 2) triggers.push("multi_contact");
  return triggers;
}

const joinNames = (names: string[]) =>
  names.length <= 1
    ? names[0] || ""
    : `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;

const ageText = (age: number | null) =>
  age === null
    ? ""
    : age <= 0
      ? "today"
      : age === 1
        ? "yesterday"
        : `${age} days ago`;

/**
 * A headline's role, for a sentence: "Snr Sales Director, Vanta EMEA | Site
 * Lead" -> "Snr Sales Director". The full title stays on the person.
 */
export function shortTitle(title: unknown): string {
  const role = String(title || "")
    .split(/\s+[|@•·–—]\s+|\s+at\s+|\s*,\s+|\s+-\s+/i)[0]
    .trim();
  return role.length > 40
    ? `${role.slice(0, 40).replace(/\s+\S*$/, "")}…`
    : role;
}

/** "Hubspot, HubSpot" -> "Hubspot": the same competitor in two casings. */
export function uniqueNames(value: unknown): string {
  const seen = new Set<string>();
  return String(value || "")
    .split(",")
    .map((name) => name.trim())
    .filter(
      (name) =>
        name && !seen.has(name.toLowerCase()) && seen.add(name.toLowerCase())
    )
    .join(", ");
}

/**
 * One to three plain sentences on why this account is worth a touch now,
 * built from current data at read time. Never says "immediately", never
 * promises more than the dates show. Empty when there is nothing to say.
 */
export function toWhyNow(
  account: Row,
  triggers: string[],
  nowMs = Date.now(),
  beingWorkedDays = BEING_WORKED_DEFAULT_DAYS
): string {
  const sentences: string[] = [];
  const people = signalContacts(account);
  const competitors = uniqueNames(account.account_vendors);
  const age = daysAgo(account.latest_signal_date, nowMs);

  if (!account.account_signal_is_historic && age !== null) {
    const titles = people
      .map(
        (person) => shortTitle(person.contact_job_title) || person.contact_name
      )
      .filter(Boolean)
      .slice(0, 2);
    const count = Number(account.account_contact_count ?? people.length);
    const who = titles.length
      ? `${joinNames(titles)}${count > titles.length ? ` and ${count - titles.length} other${count - titles.length > 1 ? "s" : ""}` : ""}`
      : "Someone at the account";
    sentences.push(
      `${who} showed signals toward ${competitors || "a competitor"}, the latest ${ageText(age)}.`
    );
  } else if (account.account_signal_is_historic && competitors) {
    sentences.push(
      `They have an existing relationship with ${competitors} (no dated signal).`
    );
  }

  const confirmed = withoutSource(account.account_confirmed_vendor);
  if (confirmed) sentences.push(`Job postings confirm they use ${confirmed}.`);
  const project = withoutSource(account.account_confirmed_project);
  if (project)
    sentences.push(`Job postings describe a relevant project: ${project}.`);
  if (account.account_evaluating_vendors_confirmed === true) {
    sentences.push("Your team confirmed they are evaluating vendors.");
  }
  if (triggers.includes("optimal_outreach_window")) {
    sentences.push(
      `The optimal outreach date is ${formatDay(account.account_optimal_outreach_date, nowMs)}.`
    );
  }
  if (triggers.includes("renewal_within_90d")) {
    sentences.push(
      `Their estimated renewal is ${formatDay(account.account_estimated_renewal_date, nowMs)}.`
    );
  }
  if (!sentences.length) return "";

  const status = toWorkStatus(account, { beingWorkedDays, nowMs });
  if (status === "not_worked") sentences.push("Not contacted yet.");
  else if (status === "contacted" && account.outreach_last_date) {
    sentences.push(
      `Last outreach was ${formatDay(account.outreach_last_date, nowMs)}.`
    );
  }
  return sentences.join(" ");
}

const SIGNAL_VERBS: Record<string, string> = {
  Like: "Reacted to",
  Comment: "Commented on",
  Follow: "Followed",
  Connection: "Joined the network of",
  // The neutral label API v2 can send in place of the four above.
  Activity: "Showed activity toward"
};

/** What one signal contact did, in a line. Empty for a committee member. */
export function toWhatTheyDid(
  contact: Row,
  nowMs = Date.now(),
  // A date the reader already has (the account's latest signal) is not repeated.
  knownDate = ""
): string {
  if (contact.contact_type === "Buying Committee") return "";
  const signal = (contact.signals || [])[0];
  if (!signal) return "";
  const sameDay =
    Boolean(knownDate) &&
    String(signal.signal_date || "").slice(0, 10) === knownDate.slice(0, 10);
  if (signal.signal_summary) {
    const date = sameDay ? "" : formatDay(signal.signal_date, nowMs);
    return `${signal.signal_summary}${date ? ` (${date})` : ""}`;
  }
  const verb =
    SIGNAL_VERBS[signal.signal_type] || signal.signal_type || "Signal";
  const target =
    signal.signal_type === "Like" || signal.signal_type === "Comment"
      ? " a post by"
      : "";
  const competitor = signal.vendor_name
    ? `${target} ${signal.vendor_name}`
    : "";
  const date = sameDay ? "" : formatDay(signal.signal_date, nowMs);
  return `${verb}${competitor}${date ? ` on ${date}` : ""}`.trim();
}

const FIT_RANK: Record<string, number> = {
  "Strong fit": 0,
  "Potential fit": 1
};

export function toPeople(account: Row, max = 3, nowMs = Date.now()): Row[] {
  const byRecency = (a: Row, b: Row) =>
    String(b.contact_latest_signal_date || "").localeCompare(
      String(a.contact_latest_signal_date || "")
    );
  const byFit = (a: Row, b: Row) =>
    (FIT_RANK[a.contact_fit] ?? 2) - (FIT_RANK[b.contact_fit] ?? 2);
  const engaged = signalContacts(account).sort(
    (a, b) => byFit(a, b) || byRecency(a, b)
  );
  const committee = [...(account.buying_committee || [])].sort(byFit);
  return [...engaged, ...committee].slice(0, max).map((person) => {
    const channels = recommendedChannelsOf(person);
    return {
      contact_name: person.contact_name || "",
      contact_job_title: person.contact_job_title || "",
      contact_profile_url: profileUrlOf(person),
      contact_type: person.contact_type || "Buying Committee",
      contact_fit: person.contact_fit || "",
      what_they_did: toWhatTheyDid(
        person,
        nowMs,
        String(account.latest_signal_date || "")
      ),
      recommendedAction: neutralChannelLabel(
        person.recommended_channels,
        channels
      ),
      ...(channels ? { recommendedChannels: channels } : {}),
      // Only when true: false would also mean contact info was not requested.
      ...(businessEmailOf(person.contact_work_email)
        ? { has_business_email: true }
        : {})
    };
  });
}

function exclusionReason(
  account: Row,
  options: PrioritizeOptions,
  nowMs: number
): ExclusionReason | null {
  const applies = EXCLUSIONS_BY_GOAL[options.goal];
  const has = (reason: ExclusionReason) => applies.includes(reason);
  if (has("customer") && account.crm_is_customer === true) return "customer";
  if (has("dismissed") && account.account_dismissed_date) return "dismissed";
  const owner = normalizedEmail(options.ownerEmail);
  const claimedBy = normalizedEmail(account.account_claimed_by_email);
  if (has("claimed_by_other") && claimedBy && claimedBy !== owner)
    return "claimed_by_other";
  if (owner) {
    const accountOwner = normalizedEmail(account.crm_account_owner_email);
    const mine = accountOwner === owner || claimedBy === owner;
    if (!mine && !(options.includeUnowned && !accountOwner))
      return "owned_by_other";
  }
  if (has("being_worked")) {
    if (account.crm_has_open_opp === true) return "being_worked";
    const lastOutreach = daysAgo(account.outreach_last_date, nowMs);
    if (
      lastOutreach !== null &&
      lastOutreach <= (options.beingWorkedDays ?? BEING_WORKED_DEFAULT_DAYS)
    ) {
      return "being_worked";
    }
  }
  if (has("recently_lost") && isClosedLostStage(account.crm_latest_opp_stage)) {
    const closed = daysAgo(account.crm_latest_opp_close_date, nowMs);
    if (
      closed !== null &&
      closed <= (options.recentlyLostDays ?? RECENTLY_LOST_DEFAULT_DAYS)
    ) {
      return "recently_lost";
    }
  }
  if (options.since) {
    const changed =
      inWindow(account.latest_signal_date, options.since) ||
      inWindow(account.account_found_date, options.since) ||
      inWindow(
        account.account_optimal_outreach_date,
        options.since,
        addDaysIso(todayIso(nowMs), 7)
      );
    if (!changed) return "no_change_since";
  }
  return null;
}

/**
 * Rank candidate accounts for a goal. Returns the short list with reasons,
 * and counts for everything left out. Priority is the ranking (playbook):
 * accounts are ordered by tier, High > Medium > Low > Nurture, and within a
 * tier keep the order the API returned them in (sort=account_priority).
 * Triggers only explain the pick in why_now; they never move an account.
 */
export function prioritizeAccounts(
  candidates: Row[],
  options: PrioritizeOptions
) {
  const nowMs = options.nowMs ?? Date.now();
  const excludedCounts = Object.fromEntries(
    EXCLUSION_REASONS.map((reason) => [reason, 0])
  ) as Record<ExclusionReason, number>;
  const excluded: Row[] = [];
  const ranked: Row[] = [];
  const seen = new Set<string>();

  for (const [candidateIndex, account] of candidates.entries()) {
    if (!account?.account_id || seen.has(account.account_id)) continue;
    seen.add(account.account_id);
    let reason = exclusionReason(account, options, nowMs);
    const triggers = toTriggers(account, nowMs);
    const whyNow = reason
      ? ""
      : toWhyNow(account, triggers, nowMs, options.beingWorkedDays);
    if (!reason && !whyNow) reason = "no_reason_to_rank";
    if (reason) {
      excludedCounts[reason] += 1;
      if (options.includeExcluded) {
        excluded.push({
          account_id: account.account_id,
          company_name: account.company_name || "",
          account_priority: account.account_priority || "",
          excluded_because: reason
        });
      }
      continue;
    }
    ranked.push({
      account,
      triggers,
      whyNow,
      tierRank: priorityTierRank(account.account_priority),
      candidateIndex
    });
  }

  ranked.sort(
    (first, second) =>
      first.tierRank - second.tierRank ||
      first.candidateIndex - second.candidateIndex
  );

  // Ranked best first; the array order is the rank.
  const accounts = ranked
    .slice(0, options.limit)
    .map(({ account, triggers, whyNow }) => ({
      account_id: account.account_id,
      company_name: account.company_name || "",
      company_domain: account.company_domain || "",
      account_priority: account.account_priority || "",
      account_vendor_cycle_stage: account.account_vendor_cycle_stage || "",
      account_vendors: account.account_vendors || "",
      why_now: whyNow,
      triggers,
      work_status: toWorkStatus(account, {
        beingWorkedDays: options.beingWorkedDays,
        nowMs
      }),
      // Optimal-outreach and renewal dates are in why_now when they matter.
      latest_signal_date: account.latest_signal_date || "",
      crm_account_owner_email: account.crm_account_owner_email || "",
      crm_account_url: account.crm_account_url || "",
      ...(options.goal === "advertising"
        ? {}
        : { people: toPeople(account, options.peoplePerAccount ?? 2, nowMs) })
    }));

  const people = accounts.flatMap((account: Row) => account.people || []);
  // Blank fields carry no information and cost tokens: drop them from the
  // ranked rows (an empty what_they_did or recommendedAction stays meaningful).
  accounts.forEach((account: Row) => {
    withoutBlanks(account);
    (account.people || []).forEach(withoutBlanks);
  });
  return {
    goal: options.goal,
    accounts,
    total_candidates: seen.size,
    ranked_count: ranked.length,
    excluded_counts: Object.fromEntries(
      Object.entries(excludedCounts).filter(([, count]) => count > 0)
    ),
    ...(options.includeExcluded ? { excluded } : {}),
    ...(options.goal === "advertising"
      ? {}
      : {
          // What the page shows, not whether a plan exists: the weekly plan
          // only stamps the contacts it allocated, so a configured plan can
          // still leave every person returned here without a recommendation.
          recommendations_present: people.length
            ? people.some((person) => person.recommendedAction)
            : null
        })
  };
}

const KEEP_BLANK = new Set(["what_they_did", "recommendedAction", "why_now"]);

function withoutBlanks(row: Row): Row {
  Object.keys(row).forEach((key) => {
    if ((row[key] === "" || row[key] === null) && !KEEP_BLANK.has(key))
      delete row[key];
  });
  return row;
}

// ── find_accounts ───────────────────────────────────────────────────────────

export const FIND_DEFAULT_FIELDS = [
  "company_name",
  "company_domain",
  "account_priority",
  "account_vendor_cycle_stage",
  "account_vendors",
  "latest_signal_date",
  "account_signal_is_historic",
  "crm_account_owner_email",
  "account_contact_count",
  "crm_is_customer",
  "crm_has_open_opp",
  "outreach_started",
  "outreach_last_date",
  "account_claimed_by_email",
  "account_dismissed_date"
];

// Read only to work out work_status; dropped unless the caller asked.
const WORK_STATUS_FIELDS = [
  "crm_is_customer",
  "crm_has_open_opp",
  "outreach_started",
  "outreach_last_date",
  "account_claimed_by_email",
  "account_dismissed_date"
];

// Includes that add a list to each row; the API returns a list only when
// `fields` names it (or one of its keys).
const LIST_INCLUDES = ["contacts", "buying_committee", "job_postings"];

/**
 * The API fields for a find_accounts read and the work-status inputs to drop
 * from the rows afterwards. `work_status` is computed here, never sent.
 */
export function toFindFields(
  requested: string[] = [],
  include: string[] = []
): {
  fields: string[];
  hidden: string[];
} {
  const apiRequested = requested.filter((field) => field !== "work_status");
  const base = apiRequested.length ? apiRequested : FIND_DEFAULT_FIELDS;
  const hidden = WORK_STATUS_FIELDS.filter(
    (field) => !apiRequested.includes(field)
  );
  const lists = LIST_INCLUDES.filter(
    (list) =>
      include.includes(list) &&
      !base.some((field) => field === list || field.startsWith(`${list}.`))
  );
  return {
    fields: [...new Set([...base, ...hidden, ...lists])],
    hidden
  };
}

export function toFoundAccount(
  account: Row,
  hidden: string[],
  nowMs = Date.now()
): Row {
  const row: Row = {
    ...account,
    work_status: toWorkStatus(account, { nowMs })
  };
  hidden.forEach((field) => delete row[field]);
  return row;
}

// ── get_account_brief ───────────────────────────────────────────────────────

export const BRIEF_SECTIONS = [
  "summary",
  "timeline",
  "people",
  "outreach",
  "opportunities",
  "job_postings",
  "org_chart"
] as const;

// The account's team structure (GET /accounts/{id}/org-chart):
// teams, then everyone on them with manager_id pointing at their likely
// manager. Reporting lines are inferred from job titles, never stored.
export const ORG_CHART_NOTE =
  "Reporting lines are inferred from job titles (each person reports to the nearest more senior teammate; team heads to the matching executive; executives to the CEO or founder). Present them as likely, not known.";

export function toBriefOrgChart(data: Row | null | undefined): Row | null {
  if (!data) return null;
  const people = Array.isArray(data.people) ? (data.people as Row[]) : [];
  return {
    reporting_lines_inferred: true,
    note: ORG_CHART_NOTE,
    teams: Array.isArray(data.teams) ? data.teams : [],
    people: people.map((person) => ({
      person_id: person.person_id || "",
      manager_id: person.manager_id ?? null,
      contact_name: person.contact_name || "",
      contact_job_title: person.contact_job_title || "",
      contact_profile_url: profileUrlOf(person),
      contact_team: person.contact_team || "",
      contact_seniority_level: person.contact_seniority_level ?? null,
      contact_location: person.contact_location || "",
      contact_sources: Array.isArray(person.contact_sources)
        ? person.contact_sources
        : [],
      contact_buying_committee_role: person.contact_buying_committee_role || "",
      contact_in_crm: person.contact_in_crm === true,
      contact_is_warm: person.contact_is_warm === true,
      outreach_contacted: person.outreach_contacted === true,
      outreach_last_contacted_date: person.outreach_last_contacted_date || "",
      outreach_replied: person.outreach_replied === true,
      outreach_last_replied_date: person.outreach_last_replied_date || "",
      outreach_contacted_by_name: person.outreach_contacted_by_name || "",
      vendor_names: Array.isArray(person.vendor_names)
        ? person.vendor_names
        : [],
      latestSignalDate: person.contact_latest_signal_date || ""
    })),
    crm_contacts_omitted: Number(data.crm_contacts_omitted) || 0
  };
}

export function toBriefSummary(account: Row, nowMs = Date.now()): Row {
  const triggers = toTriggers(account, nowMs);
  return {
    account_priority: account.account_priority || "",
    account_vendor_cycle_stage: account.account_vendor_cycle_stage || "",
    account_vendor_cycle_reason: account.account_vendor_cycle_reason || "",
    account_vendors: account.account_vendors || "",
    why_now: toWhyNow(account, triggers, nowMs),
    triggers,
    work_status: toWorkStatus(account, { nowMs }),
    account_icp_fit: account.account_icp_fit === true,
    account_icp_fit_reason: account.account_icp_fit_reason || "",
    account_confirmed_vendor: account.account_confirmed_vendor || "",
    account_confirmed_project: account.account_confirmed_project || "",
    account_estimated_renewal_date:
      account.account_estimated_renewal_date || "",
    account_optimal_outreach_date: account.account_optimal_outreach_date || "",
    crm_account_owner_email: account.crm_account_owner_email || "",
    crm_account_url: account.crm_account_url || "",
    crm_is_customer: account.crm_is_customer === true,
    outreach_summary: account.outreach_summary || "",
    outreach_attribution: normalizeAttributionValue(
      account.outreach_attribution
    )
  };
}

const dayOf = (value: unknown) => String(value || "").slice(0, 10);
const countText = (n: number, word: string) =>
  `${n} ${word}${n === 1 ? "" : "s"}`;
// A visited page without its query string: tracking parameters say nothing a
// reader needs and can name the ad platform.
const pageWithoutQuery = (url: unknown) => String(url || "").split(/[?#]/)[0];

// How timeline items sort within one day, kept off the items
// themselves. Ad days have no time, so they go first (an ad shown that day
// came no later than what followed); signals next; then timestamped rows by
// time; day-only CRM rows (a booked-meeting date, deals) last.
const DAY_SORT = new WeakMap<Row, string>();
const AD_DAY_RANK = "0";
const SIGNAL_RANK = "1";
const TIMED_RANK = "2";
const DAY_ONLY_RANK = "3";
// A timestamp as a sortable ISO string; "" when it isn't one.
const isoOf = (value: unknown): string => {
  const t = Date.parse(String(value || ""));
  return Number.isFinite(t) ? new Date(t).toISOString() : "";
};
const sortKeyed = (item: Row, rank: string, at = ""): Row => {
  DAY_SORT.set(item, `${rank}|${at}`);
  return item;
};
export const compareBriefTimelineItems = (a: Row, b: Row): number =>
  String(a.date).localeCompare(String(b.date)) ||
  (DAY_SORT.get(a) || `${DAY_ONLY_RANK}|`).localeCompare(
    DAY_SORT.get(b) || `${DAY_ONLY_RANK}|`
  );

/**
 * The account's ads history as timeline items:
 *   - added_to_ads_list: when the account joined the ads list;
 *   - ads_shown: each run of impression-only days (no gap over one day);
 *   - ad_engagement: each day with a click or an engagement;
 *   - ad_click: a CRM-recorded click on an ad;
 *   - ad_visit: a website visit or form whose link came from an ad;
 *   - social_visit: a visit, form or click whose link came from the ad
 *     platform's site but not from an ad.
 * Days before the account joined the list say so in the summary.
 */
export function toBriefAdEvents(adsTimeline?: Row | null): Row[] {
  if (!adsTimeline) return [];
  const events: Row[] = [];
  const item = (date: string, type: string, summary: string, actor = "") =>
    sortKeyed({ date, type, actor, summary, attribution: "" }, AD_DAY_RANK);
  if (adsTimeline.added_to_list_date) {
    events.push(
      item(
        dayOf(adsTimeline.added_to_list_date),
        "added_to_ads_list",
        "Added to your ads list"
      )
    );
  }
  type Run = {
    start: string;
    end: string;
    days: number;
    impressions: number;
    beforeList: boolean;
  };
  let run: Run | null = null;
  const closeRun = () => {
    if (!run) return;
    const range =
      run.start === run.end ? run.start : `${run.start} to ${run.end}`;
    events.push(
      item(
        run.start,
        "ads_shown",
        `Shown ads on ${countText(run.days, "day")} (${range}, ${countText(run.impressions, "impression")})${run.beforeList ? ", before added to list" : ""}`
      )
    );
    run = null;
  };
  const days = [...((adsTimeline.ad_days as Row[]) || [])].sort((a, b) =>
    dayOf(a.date).localeCompare(dayOf(b.date))
  );
  for (const day of days) {
    const date = dayOf(day.date);
    if (!date) continue;
    const beforeList = day.before_list === true;
    const clicks = Number(day.clicks) || 0;
    const siteClicks = Number(day.landing_page_clicks) || 0;
    const engagements = Number(day.engagements) || 0;
    const impressions = Number(day.impressions) || 0;
    if (clicks || siteClicks || engagements) {
      closeRun();
      events.push(
        item(
          date,
          "ad_engagement",
          [
            clicks ? countText(clicks, "ad click") : "",
            siteClicks ? countText(siteClicks, "website click") : "",
            engagements ? countText(engagements, "engagement") : "",
            impressions ? countText(impressions, "impression") : ""
          ]
            .filter(Boolean)
            .join(", ") + (beforeList ? ", before added to list" : "")
        )
      );
      continue;
    }
    if (!impressions) continue;
    const current = run as Run | null;
    if (
      current &&
      current.beforeList === beforeList &&
      Date.parse(date) - Date.parse(current.end) <= 2 * DAY_MS
    ) {
      current.end = date;
      current.days += 1;
      current.impressions += impressions;
      continue;
    }
    closeRun();
    run = { start: date, end: date, days: 1, impressions, beforeList };
  }
  closeRun();
  for (const visit of (adsTimeline.visits as Row[]) || []) {
    if (!visit.activity_at) continue;
    const fromAd = visit.ad_click_source === "ad";
    // Only a real URL names a page; an ad click row can carry CRM text.
    const page = /^https?:\/\//i.test(String(visit.page_url || ""))
      ? pageWithoutQuery(visit.page_url)
      : "";
    const isClick = visit.activity_type === "ad_click";
    // Type and wording agree: only a click from an ad says "an ad".
    const summary =
      isClick && fromAd
        ? `Clicked an ad${page ? ` to ${page}` : ""}`
        : isClick
          ? `Clicked a link to ${page || "your website"} on the ad platform's site, not an ad`
          : `${visit.activity_type === "form_submission" ? "Filled a form on" : "Visited"} ${page || "your website"} ${fromAd ? "from an ad" : "from the ad platform's site, not an ad"}`;
    events.push(
      sortKeyed(
        {
          date: dayOf(visit.activity_at),
          // An organic link from the ad platform's site is not an ad visit,
          // and an ad click is not a website visit.
          type: !fromAd ? "social_visit" : isClick ? "ad_click" : "ad_visit",
          actor: visit.contact_name || "",
          summary,
          attribution: ""
        },
        TIMED_RANK,
        isoOf(visit.activity_at)
      )
    );
  }
  return events;
}

/**
 * One dated list, oldest first: signals, our outreach, replies, meetings,
 * opportunities and ads. Historic (undated) signals are returned
 * separately.
 */
export function toBriefTimeline({
  account,
  outreach,
  opportunities
}: {
  account: Row;
  outreach?: Row | null;
  opportunities?: Row[] | null;
}): { timeline: Row[]; pre_existing_relationships: Row[] } {
  const timeline: Row[] = [];
  const preExisting: Row[] = [];
  for (const contact of account.contacts || []) {
    for (const signal of contact.signals || []) {
      if (signal.signal_is_historic || !signal.signal_date) {
        preExisting.push({
          actor: contact.contact_name || "",
          actor_title: contact.contact_job_title || "",
          vendor_name: signal.vendor_name || ""
        });
        continue;
      }
      timeline.push(
        sortKeyed(
          {
            date: String(signal.signal_date).slice(0, 10),
            type: "signal",
            actor: contact.contact_name || "",
            summary:
              signal.signal_summary ||
              `${signal.signal_type || "Signal"}${signal.vendor_name ? ` toward ${signal.vendor_name}` : ""}`,
            attribution: ""
          },
          SIGNAL_RANK
        )
      );
    }
  }
  const adsTimeline = outreach?.ads_timeline || null;
  for (const activity of outreach?.activities || []) {
    if (!activity.activity_at) continue;
    // Ad-click visits come from ads_timeline.visits instead.
    if (adsTimeline && activity.ad_click_source) continue;
    const inbound =
      /in/i.test(String(activity.direction || "")) &&
      !/out/i.test(String(activity.direction || ""));
    const activityItem: Row = {
      date: String(activity.activity_at).slice(0, 10),
      type:
        activity.activity_type === "meeting"
          ? "meeting"
          : inbound
            ? "reply"
            : "outreach",
      actor: inbound ? activity.contact_name || "" : activity.owner_name || "",
      summary: [activity.activity_type, activity.subject]
        .filter(Boolean)
        .join(": "),
      attribution: normalizeAttributionValue(activity.outreach_attribution)
    };
    timeline.push(
      sortKeyed(activityItem, TIMED_RANK, isoOf(activity.activity_at))
    );
  }
  const meetingDate = outreach?.outreach_timeline?.meeting_booked_date;
  if (meetingDate && !timeline.some((item) => item.type === "meeting")) {
    timeline.push({
      date: String(meetingDate).slice(0, 10),
      type: "meeting",
      actor: "",
      summary: "Meeting booked",
      attribution: normalizeAttributionValue(outreach?.outreach_attribution)
    });
  }
  for (const opp of opportunities || []) {
    if (opp.crm_opp_created_date) {
      timeline.push({
        date: String(opp.crm_opp_created_date).slice(0, 10),
        type: "opportunity_created",
        actor: "",
        summary:
          `${opp.crm_opp_name || "Opportunity"}${opp.crm_opp_amount ? ` (${opp.crm_opp_amount})` : ""}, ${opp.crm_opp_stage || ""}`.replace(
            /, $/,
            ""
          ),
        attribution: normalizeAttributionValue(opp.outreach_attribution)
      });
    }
    if (opp.crm_opp_is_closed && opp.crm_opp_close_date) {
      timeline.push({
        date: String(opp.crm_opp_close_date).slice(0, 10),
        type: isClosedWonStage(opp.crm_opp_stage)
          ? "closed_won"
          : isClosedLostStage(opp.crm_opp_stage)
            ? "closed_lost"
            : "opportunity_closed",
        actor: "",
        summary: `${opp.crm_opp_name || "Opportunity"}: ${opp.crm_opp_stage || "closed"}`,
        attribution: normalizeAttributionValue(opp.outreach_attribution)
      });
    }
  }
  timeline.push(...toBriefAdEvents(adsTimeline));
  // By day, then within a day: ad days, signals, timed rows by time, day-only
  // rows. A same-day ad visit at 10:00 lists before the 14:00 meeting.
  timeline.sort(compareBriefTimelineItems);
  return { timeline, pre_existing_relationships: preExisting };
}

const personKey = (value: unknown) =>
  String(value || "")
    .trim()
    .toLowerCase();

/**
 * Each person's last touch (latest outbound or reply, YYYY-MM-DD) from the
 * outreach read's contact_activity, keyed by email and by name: those rows
 * carry no profile URL.
 */
export function toLastTouchByPerson(
  outreach?: Row | null
): Map<string, string> {
  const lastTouch = new Map<string, string>();
  for (const activity of (outreach?.contact_activity || []) as Row[]) {
    const date = [
      activity.outreach_last_outbound_at,
      activity.outreach_last_reply_at
    ]
      .map((value) => String(value || "").slice(0, 10))
      .filter(Boolean)
      .sort()
      .pop();
    if (!date) continue;
    [activity.contact_work_email, activity.contact_name]
      .map(personKey)
      .filter(Boolean)
      .forEach((key) => {
        if ((lastTouch.get(key) || "") < date) lastTouch.set(key, date);
      });
  }
  return lastTouch;
}

export function toBriefPerson(
  person: Row,
  nowMs = Date.now(),
  lastTouchByPerson: Map<string, string> = new Map()
): Row {
  const lastTouch =
    lastTouchByPerson.get(personKey(person.contact_work_email)) ||
    lastTouchByPerson.get(personKey(person.contact_name)) ||
    "";
  const channels = recommendedChannelsOf(person);
  return {
    contact_name: person.contact_name || "",
    contact_job_title: person.contact_job_title || "",
    contact_profile_url: profileUrlOf(person),
    contact_type: person.contact_type || "Buying Committee",
    contact_role: person.contact_role || "",
    contact_fit: person.contact_fit || "",
    businessEmail: businessEmailOf(person.contact_work_email),
    businessPhone: person.contact_phone_number || "",
    what_they_did: toWhatTheyDid(person, nowMs),
    latestSignalDate: person.contact_latest_signal_date || "",
    recommendedAction: neutralChannelLabel(
      person.recommended_channels,
      channels
    ),
    ...(channels ? { recommendedChannels: channels } : {}),
    outreach_contacted: person.outreach_contacted === true,
    outreach_replied: person.outreach_replied === true,
    outreach_contacted_by_name: person.outreach_contacted_by_name || "",
    last_touch_date: lastTouch
  };
}

// ── whats_changed ───────────────────────────────────────────────────────────

export const WHATS_CHANGED_GROUP_CAP = 25;

export const CHANGE_GROUPS = [
  "new_accounts",
  "new_signals",
  "outreach_started",
  "replies",
  "meetings_booked",
  "opportunities_created",
  "closed_won",
  "closed_lost"
] as const;

export type ChangeGroup = (typeof CHANGE_GROUPS)[number];

/**
 * The v2 date field each group reads, filtered to the window on the server.
 * replies is the exception: its count is /analytics/outreach replied_count
 * for the window, and its items are accounts with any reply, each dated by
 * its contacts' own reply dates from /outreach (toLatestReplyInWindow). Its
 * entry here is not used to window the read.
 */
export const CHANGE_GROUP_DATE_FIELD: Record<ChangeGroup, string> = {
  new_accounts: "account_found_date",
  new_signals: "latest_signal_date",
  outreach_started: "outreach_first_after_signal_date",
  replies: "outreach_last_date",
  meetings_booked: "outreach_meeting_booked_date",
  opportunities_created: "crm_latest_opp_created_date",
  closed_won: "crm_latest_opp_close_date",
  closed_lost: "crm_latest_opp_close_date"
};

export const CHANGE_FIELDS = [
  "company_name",
  "account_priority",
  "account_vendors",
  "latest_signal_date",
  "latest_signal_summary",
  "account_found_date",
  "outreach_first_after_signal_date",
  "outreach_last_date",
  "outreach_any_replied",
  "outreach_meeting_booked_date",
  "outreach_attribution",
  "crm_latest_opp_created_date",
  "crm_latest_opp_close_date",
  "crm_latest_opp_stage",
  "crm_latest_opp_amount",
  "crm_account_owner_email"
];

const attributionText = (row: Row) => {
  const label = normalizeAttributionValue(row.outreach_attribution);
  return label ? `; attribution ${label}` : "";
};

const amountText = (amount: unknown) =>
  typeof amount === "number" && amount > 0 ? ` (${amount})` : "";

/**
 * Server-side conditions that narrow a group's read beyond its date window,
 * so the read's pagination.total is the group's count.
 */
export function toChangeGroupConditions(
  group: ChangeGroup,
  since: string
): QueryPairs {
  switch (group) {
    case "new_signals":
      return [["filter[account_found_date][lt]", since]];
    case "replies":
      return [["filter[outreach_any_replied]", "true"]];
    case "closed_won":
      return [["filter[crm_latest_opp_stage][contains]", "won"]];
    case "closed_lost":
      return [["filter[crm_latest_opp_stage][contains]", "lost"]];
    default:
      return [];
  }
}

/**
 * The account's latest reply inside the window, from its /outreach
 * contact_activity: each contact's last reply date and classification.
 * Empty when nobody replied inside the window.
 */
export function toLatestReplyInWindow(
  outreach: Row | null | undefined,
  since: string,
  until: string
): { outreach_last_reply_at: string; outreach_reply_classification: string } {
  const replies = ((outreach?.contact_activity || []) as Row[])
    .map((contact) => ({
      outreach_last_reply_at: String(
        contact.outreach_last_reply_at || ""
      ).slice(0, 10),
      outreach_reply_classification: contact.outreach_reply_classification || ""
    }))
    .filter((reply) => inWindow(reply.outreach_last_reply_at, since, until))
    .sort((a, b) =>
      b.outreach_last_reply_at.localeCompare(a.outreach_last_reply_at)
    );
  return (
    replies[0] || {
      outreach_last_reply_at: "",
      outreach_reply_classification: ""
    }
  );
}

/** Keep the rows that really belong to a group and say what happened. */
export function toChangeItems(
  group: ChangeGroup,
  rows: Row[],
  since: string,
  until: string
): Row[] {
  // A reply is dated by the reply itself, not by the latest outreach.
  const dateField =
    group === "replies"
      ? "outreach_last_reply_at"
      : CHANGE_GROUP_DATE_FIELD[group];
  const keep = (row: Row) => {
    if (!inWindow(row[dateField], since, until)) return false;
    if (group === "new_signals")
      return !inWindow(row.account_found_date, since, until);
    if (group === "closed_won")
      return isClosedWonStage(row.crm_latest_opp_stage);
    if (group === "closed_lost")
      return isClosedLostStage(row.crm_latest_opp_stage);
    return true;
  };
  const summaryOf = (row: Row): string => {
    switch (group) {
      case "new_accounts":
        return (
          row.latest_signal_summary ||
          `New account with signals toward ${row.account_vendors || "a competitor"}.`
        );
      case "new_signals":
        return (
          row.latest_signal_summary ||
          `New signal toward ${row.account_vendors || "a competitor"}.`
        );
      case "outreach_started":
        return "First outreach after the signal.";
      case "replies":
        return `Replied to outreach${row.outreach_reply_classification ? ` (${row.outreach_reply_classification})` : ""}.`;
      case "meetings_booked":
        return `Meeting booked${attributionText(row)}.`;
      case "opportunities_created":
        return `Opportunity created${amountText(row.crm_latest_opp_amount)}, ${row.crm_latest_opp_stage || ""}${attributionText(row)}.`;
      case "closed_won":
      case "closed_lost":
        return `${row.crm_latest_opp_stage}${amountText(row.crm_latest_opp_amount)}${attributionText(row)}.`;
      default:
        return "";
    }
  };
  return rows
    .filter(keep)
    .map((row) => ({
      account_id: row.account_id,
      company_name: row.company_name || "",
      date: String(row[dateField]).slice(0, 10),
      summary: summaryOf(row),
      ...(group === "replies"
        ? {
            outreach_reply_classification:
              row.outreach_reply_classification || ""
          }
        : {}),
      ...([
        "meetings_booked",
        "opportunities_created",
        "closed_won",
        "closed_lost"
      ].includes(group)
        ? {
            outreach_attribution: normalizeAttributionValue(
              row.outreach_attribution
            )
          }
        : {}),
      ...(["opportunities_created", "closed_won", "closed_lost"].includes(group)
        ? { crm_latest_opp_amount: row.crm_latest_opp_amount ?? null }
        : {})
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

// ── get_roi_report ──────────────────────────────────────────────────────────

export const SOURCED_ATTRIBUTIONS = ["sourced_direct", "sourced_inbound"];
export const INFLUENCED_ATTRIBUTIONS = ["influenced"];
export const ROI_MIN_CLOSED_DEALS = 20;

export const ROI_METRICS = [
  "deals-and-meetings",
  "pipeline-coverage",
  "priority-breakdown",
  "outreach",
  "win-rate",
  "confirmed-evaluations"
] as const;

const num = (value: unknown) =>
  typeof value === "number" && Number.isFinite(value) ? value : 0;
const sumBy = (rows: Row[], pick: (row: Row) => unknown) =>
  rows.reduce((total, row) => total + num(pick(row)), 0);

/** Previous period of the same length, ending the day before start. */
export function toPreviousPeriod(startDate: string, endDate: string) {
  const days = Math.round(
    ((toDayMs(endDate) as number) - (toDayMs(startDate) as number)) / DAY_MS
  );
  const previousEnd = addDaysIso(startDate, -1);
  return { start_date: addDaysIso(previousEnd, -days), end_date: previousEnd };
}

/**
 * The attribution values a deal read asks for: the bucket's verdicts, narrowed
 * to the caller's outreach_attribution filter when there is one. Empty means
 * the caller filtered the bucket out, so the read is skipped.
 */
export function toDealVerdicts(
  bucketVerdicts: string[],
  requested: unknown
): string[] {
  const wanted = normalizeAttributionValues(asList(requested));
  return wanted.length
    ? bucketVerdicts.filter((verdict) => wanted.includes(verdict))
    : bucketVerdicts;
}

/**
 * The ROI answer for one period. `metrics` are the /analytics responses'
 * `data`; `dealAccounts` are /accounts rows whose latest opportunity was
 * created or closed in the period with a sourced or influenced attribution.
 * `dealReadsCapped` is true when a deal read stopped before its last row.
 */
export function toRoiReport({
  period,
  metrics,
  dealAccounts: dealReads,
  dealReadsCapped = false
}: {
  period: { start_date: string; end_date: string };
  metrics: Record<string, Row | null>;
  dealAccounts: Row[];
  dealReadsCapped?: boolean;
}): Row {
  // An opportunity created and closed in the period comes back from both the
  // created and the closed read: count each account once.
  const dealAccounts = [
    ...new Map(dealReads.map((row) => [row.account_id, row] as const)).values()
  ];
  const deals = metrics["deals-and-meetings"] || {};
  const labelCounts = (normalizeAttributionLabelCounts(
    deals.attribution_label_counts
  ) || {}) as Row;
  const meetingCounts = (labelCounts.meetings || {}) as Row;
  const coverage = metrics["pipeline-coverage"] || {};
  const priority = metrics["priority-breakdown"] || {};
  const outreach = metrics.outreach || {};
  const winRate = metrics["win-rate"] || {};

  const createdInPeriod = dealAccounts.filter((row) =>
    inWindow(
      row.crm_latest_opp_created_date,
      period.start_date,
      period.end_date
    )
  );
  const wonInPeriod = dealAccounts.filter(
    (row) =>
      isClosedWonStage(row.crm_latest_opp_stage) &&
      inWindow(
        row.crm_latest_opp_close_date,
        period.start_date,
        period.end_date
      )
  );
  const bucket = (rows: Row[], verdicts: string[]) =>
    rows.filter((row) =>
      verdicts.includes(normalizeAttributionValue(row.outreach_attribution))
    );
  const sourcedOpps = bucket(createdInPeriod, SOURCED_ATTRIBUTIONS);
  const influencedOpps = bucket(createdInPeriod, INFLUENCED_ATTRIBUTIONS);
  const sourcedWins = bucket(wonInPeriod, SOURCED_ATTRIBUTIONS);

  const withWon = num(winRate.closed_won_with_signal_count);
  const withLost = num(winRate.closed_lost_with_signal_count);
  const withoutWon = num(winRate.closed_won_without_signal_count);
  const withoutLost = num(winRate.closed_lost_without_signal_count);
  const sampleSizeOk =
    withWon + withLost >= ROI_MIN_CLOSED_DEALS &&
    withoutWon + withoutLost >= ROI_MIN_CLOSED_DEALS;

  const caveats: string[] = [];
  if (withWon + withLost < ROI_MIN_CLOSED_DEALS) {
    caveats.push(
      `Win rate with a signal is based on ${withWon + withLost} closed deal${withWon + withLost === 1 ? "" : "s"}, too few to compare.`
    );
  }
  caveats.push(
    "Win rate without a signal and pipeline coverage are workspace-wide: they ignore the filters."
  );
  caveats.push(
    "Opportunity and closed-won counts use each account's latest opportunity, so an account with two new deals in the period counts once."
  );
  caveats.push(
    "Sourced and influenced deals are bucketed by the account's outreach_attribution, not by each opportunity's own label; get_account_brief shows the per-opportunity attribution."
  );
  if (dealReadsCapped) {
    caveats.push(
      "More accounts had opportunities in the period than were read, so sourced and influenced opportunity, pipeline and closed-won numbers are lower bounds."
    );
  }
  if (num(meetingCounts.pending_analysis) > 0) {
    caveats.push(
      `${num(meetingCounts.pending_analysis)} meeting${num(meetingCounts.pending_analysis) === 1 ? " is" : "s are"} not attributed yet (pending_analysis) and are in no bucket.`
    );
  }
  if (
    coverage.opportunity_percent === null ||
    coverage.opportunity_percent === undefined
  ) {
    caveats.push(
      "Pipeline coverage is unavailable: too much open pipeline could not be classified."
    );
  }

  const dealRow = (row: Row) => ({
    account_id: row.account_id,
    company_name: row.company_name || "",
    crm_latest_opp_stage: row.crm_latest_opp_stage || "",
    crm_latest_opp_amount: row.crm_latest_opp_amount ?? null,
    crm_latest_opp_created_date: row.crm_latest_opp_created_date || "",
    crm_latest_opp_close_date: row.crm_latest_opp_close_date || "",
    outreach_attribution: normalizeAttributionValue(row.outreach_attribution),
    reason: row.outreach_attribution_reason || ""
  });

  return {
    period,
    sourced: {
      meetings: SOURCED_ATTRIBUTIONS.reduce(
        (total, key) => total + num(meetingCounts[key]),
        0
      ),
      opportunities: sourcedOpps.length,
      pipeline: sumBy(sourcedOpps, (row) => row.crm_latest_opp_amount),
      closed_won: sourcedWins.length,
      closed_won_amount: sumBy(sourcedWins, (row) => row.crm_latest_opp_amount),
      definition: "outreach_attribution sourced_direct + sourced_inbound only"
    },
    influenced: {
      meetings: INFLUENCED_ATTRIBUTIONS.reduce(
        (total, key) => total + num(meetingCounts[key]),
        0
      ),
      opportunities: influencedOpps.length,
      pipeline: sumBy(influencedOpps, (row) => row.crm_latest_opp_amount),
      definition: "outreach_attribution influenced (never added to sourced)"
    },
    spotted_early: { meetings: num(meetingCounts.spotted_early) },
    heads_up: { meetings: num(meetingCounts.heads_up) },
    pending_analysis: { meetings: num(meetingCounts.pending_analysis) },
    after_signal: {
      meetings: num(deals.meetings_after_signal_count),
      opportunities: num(deals.deals_after_signal_count),
      pipeline: num(deals.deals_after_signal_pipeline),
      accounts: num(deals.deals_after_signal_account_count),
      definition:
        "created after a competitor signal at the account, whatever the attribution; sourced and influenced are subsets"
    },
    all_created: {
      meetings: num(deals.meetings_created_count),
      opportunities: num(deals.deals_created_count),
      pipeline: num(deals.deals_created_pipeline)
    },
    win_rate: {
      with_signal: {
        rate: winRate.win_rate_with_signal ?? null,
        won: withWon,
        lost: withLost,
        closed_won_amount: num(winRate.closed_won_with_signal_amount)
      },
      without_signal: {
        rate: winRate.win_rate_without_signal ?? null,
        won: withoutWon,
        lost: withoutLost
      },
      sample_size_ok: sampleSizeOk
    },
    pipeline_coverage: {
      open_opps: coverage.total_open_opportunities ?? null,
      with_signal: coverage.opportunity_count ?? null,
      percent: coverage.opportunity_percent ?? null,
      reliable:
        coverage.opportunity_percent !== null &&
        coverage.opportunity_percent !== undefined
    },
    activity: {
      accounts_flagged: priority.total_companies ?? null,
      high: priority.high_priority_count ?? null,
      reached_out_after_signal: outreach.outreached_after_signal_count ?? null,
      replied_after_signal: outreach.replied_after_signal_count ?? null,
      confirmed_evaluations:
        metrics["confirmed-evaluations"]?.confirmed_evaluations_count ?? null
    },
    deals: [...sourcedOpps, ...influencedOpps, ...sourcedWins]
      .filter(
        (row, index, all) =>
          all.findIndex((other) => other.account_id === row.account_id) ===
          index
      )
      .slice(0, 25)
      .map(dealRow),
    caveats
  };
}

/** Plain deltas between two reports' headline numbers. */
export function toRoiComparison(current: Row, previous: Row): Row {
  const pick = (report: Row) => ({
    sourced_meetings: report.sourced.meetings,
    sourced_opportunities: report.sourced.opportunities,
    sourced_pipeline: report.sourced.pipeline,
    sourced_closed_won_amount: report.sourced.closed_won_amount,
    influenced_pipeline: report.influenced.pipeline,
    after_signal_meetings: report.after_signal.meetings,
    after_signal_opportunities: report.after_signal.opportunities,
    after_signal_pipeline: report.after_signal.pipeline
  });
  const now = pick(current);
  const before = pick(previous);
  return {
    previous_period: previous.period,
    previous: before,
    change: Object.fromEntries(
      Object.entries(now).map(([key, value]) => [
        key,
        num(value) - num((before as Row)[key])
      ])
    )
  };
}
