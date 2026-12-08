/**
 * Filter vocabulary shared by the three competitor monitoring tools
 * (accounts, account details, leads). All three accept the same filters over
 * the same backend read path, so the enums live in one place rather than being
 * copied three ways and drifting.
 */

import {
  LEGACY_ATTRIBUTION_VALUES,
  normalizeAttributionValue,
  normalizeAttributionValues
} from "../client/attribution-labels.js";

export {
  LEGACY_ATTRIBUTION_VALUES,
  normalizeAttributionValue,
  normalizeAttributionValues
};

export const COMPETITOR_MONITORING_STAGES = [
  "aware_of_competitor",
  "previously_aware_of_competitor",
  "prospecting",
  "early_stage",
  "late_stage",
  "current_customer"
] as const;

// GET-10747 — the Competitor Monitoring dashboard's three outreach buckets
// (GET-10649). The table tool asks letterbox for display-mode priority, so
// the filter, each account's `priority` and the summary counts use these and
// match the dashboard. There is no Low.
export const COMPETITOR_MONITORING_PRIORITIES = [
  "high",
  "medium",
  "nurture"
] as const;

// The four funnel buckets the server resolves, plus the sentinel meaning "we
// have not reached out at all".
export const COMPETITOR_MONITORING_OUTREACH_STATUSES = [
  "reached_out",
  "replied",
  "opportunity_created",
  "existing_customer",
  "__no_outreach__",
  // Signal-relative predicates rather than funnel buckets: they answer "did we
  // act on the signal", and the backend unions them in alongside a bucket
  // match, so they can be combined with the five above.
  "reached_out_after_signal",
  "replied_after_signal",
  "opportunity_created_after_signal"
] as const;

// The Attribution filter's vocabulary. Mirror of
// COMPETITOR_ATTRIBUTION_FILTER_VALUES in letterbox
// (src/utils/competitor-attribution-label.js); the strings must stay
// byte-identical, since the backend drops values it does not recognise rather
// than matching them.
//
// It is a FOLD of the stored taxonomy, not a copy: the two COVERAGE values
// (`pending_analysis` and `none`) collapse into `not_attributed`, because the
// difference between "we have not scored this yet" and "there was nothing to
// score" is a statement about OUR data, not about the account.
//
// GET-10991 — the labels were renamed to the names customers read. The old
// values are still ACCEPTED (LEGACY_ATTRIBUTION_VALUES) so a saved prompt or
// skill keeps working; they are mapped to the new ones before the API call.
export const COMPETITOR_MONITORING_ATTRIBUTION = [
  "sourced_direct",
  "sourced_inbound",
  "influenced",
  "spotted_early",
  "heads_up",
  "not_attributed"
] as const;

// What the attribution parameter accepts: the current values, then the old
// spellings.
export const COMPETITOR_MONITORING_ATTRIBUTION_INPUT = [
  ...COMPETITOR_MONITORING_ATTRIBUTION,
  "direct_reply",
  "driven",
  "assisted",
  "detected",
  "competitive_deal"
] as const;

export const ATTRIBUTION_DESCRIPTION =
  'Optional: filter by the account\'s attribution verdict — WHY its meetings and opportunities happened. Accepted values, strongest claim first: sourced_direct ("Sourced (Direct)": the prospect replied to our outreach and the meeting came off that thread), sourced_inbound ("Sourced (Drove Inbound)": our outreach started it but they came inbound another way), influenced (the signal did not start the outreach, but somebody reached out after it landed), spotted_early (no outreach followed the signal at all), heads_up (the account was already being worked before the signal, so the signal cannot be credited), and "not_attributed" for accounts carrying no claim — either not scored yet, or nothing to attribute. The old names direct_reply, driven, assisted, detected and competitive_deal are still accepted and mean the same five values.';

export const COMPETITOR_MONITORING_EXISTING_ACCOUNT = [
  "existing",
  "net_new"
] as const;

// Sorting only takes effect for these three; anything else silently falls back
// to lastEngaged, so the tools do not offer it.
export const COMPETITOR_MONITORING_SORT_FIELDS = [
  "lastEngaged",
  "priority",
  "dealDateCreated"
] as const;

export const COMPETITOR_MONITORING_SORT_ORDERS = ["ASC", "DESC"] as const;

/** Sentinel for "no CRM opportunity" in the deal-status filter. */
export const COMPETITOR_NO_OPPORTUNITY_DEAL_STATUS = "__no_opportunity__";

export const STAGES_DESCRIPTION =
  "Optional: filter by sales-cycle stage: Letterdrop's guess at where the company sits in the competitor's cycle, inferred from observed activity rather than read from the competitor's CRM. Accepted values: aware_of_competitor, previously_aware_of_competitor, prospecting, early_stage, late_stage, current_customer. previously_aware_of_competitor only means the signal happened at some unknown point in the past, so it is not an in-market or active-cycle stage";

export const PRIORITY_DESCRIPTION =
  "Optional: filter by priority. Rows carry one of four values: high, medium, low (all three: reach out now) and nurture (marketing / automated campaigns, not 1:1 outreach). Accepted filter values: high, medium and nurture. low is not a filter value; reach it through preset sell_now, which holds High, Medium and Low. Use priority as the ranking as it is: do not re-weight it or combine it with stage into a score of your own";

// The API's prebuilt lists, passed straight through. The first four are the
// four jobs the data is for (see WHAT_TO_DO_SECTION in the playbook); the rest
// are the table's other views.
export const COMPETITOR_MONITORING_PRESETS = [
  "sell_now",
  "advertising_list",
  "competitive_deals",
  "customers_at_risk",
  "pilot_list",
  "capacity_outbound_list",
  "marketing"
] as const;

export const PRESET_DESCRIPTION =
  "Optional: a prebuilt list. sell_now = High, Medium and Low priority prospects to reach out to now (no customers, no open deal). advertising_list with priority nurture = Nurture prospects to market to. competitive_deals = open new-business deals where the buyer is also talking to a competitor; alert the deal owner (dealOwnerEmail), do not contact the buyer. customers_at_risk = customers with a closed-won deal signed over 90 days ago, now showing competitor signals; narrower than the CSM alert job, which uses outreach_status existing_customer and so also covers customers known only from the CRM customer field. pilot_list, capacity_outbound_list and marketing are the table's other views. Combines with every other filter";

export const DEAL_STATUS_DESCRIPTION =
  'Optional: filter by CRM deal status / stage label. Use "__no_opportunity__" for accounts with no CRM opportunity at all';

export const OUTREACH_STATUS_DESCRIPTION =
  'Optional: filter by outreach status. Funnel buckets (mutually exclusive per account): reached_out, replied, opportunity_created, existing_customer, and "__no_outreach__" for accounts nobody has contacted yet. Signal-relative predicates, which only count activity that happened after the competitor signal: reached_out_after_signal, replied_after_signal, opportunity_created_after_signal. Values from both groups can be combined; an account matching any of the selected values is returned';

export const EXISTING_ACCOUNT_DESCRIPTION =
  'Optional: "existing" (already in your CRM when we found them) or "net_new"';

export const ACCOUNT_OWNER_EMAIL_DESCRIPTION =
  "Optional: filter by the CRM account owner's email — the accountOwnerEmail each row reports. Use deal_owner_email for the owner of the CRM opportunity, which is often a different person";

export const DEAL_OWNER_EMAIL_DESCRIPTION =
  "Optional: filter by the CRM opportunity owner's email — the dealOwnerEmail each row reports. This is not the account owner; use account_owner_email for that";

export const SORT_FIELD_DESCRIPTION =
  "Optional: sort field. Accepted values: lastEngaged (default), priority, dealDateCreated";

/**
 * The stage is an inference, and previously_aware_of_competitor is
 * the one value that says nothing about a live cycle. Without this, a reader
 * takes any non-empty stage as evidence of an active opportunity and counts a
 * years-old, dateless relationship as in-market — the stage-level twin of the
 * mistake HISTORIC_CONNECTION_NOTE prevents at the contact level.
 */
export const GUESSED_STAGE_NOTE =
  "The sales-cycle stage (`stage` / `stageLabel`) is a GUESS: where we think the company sits in the competitor's cycle based on the activity we observed, never a fact from the competitor's CRM. Never state it as fact about their pipeline. `previously_aware_of_competitor` (\"Previously Aware of Competitor\") means only that a relationship with the competitor existed at some unknown past point — where accounts whose records all predate tracking land — so never count those as potentially in-market or as an active opportunity. `subStage` and `activeCycle` derive from the same guess: `activeCycle: true` is our inference, not a competitor record.";

/**
 * The past-vs-new caveat, stated once and appended to all three
 * tool descriptions.
 *
 * Some records predate tracking: the relationship already existed, and the
 * workspace's first import simply recorded it. Its only timestamp is the
 * import's, which is often TODAY, so a reader that sees a date treats a
 * years-old record as a brand-new signal — the exact mistake this note exists
 * to prevent. The app draws the distinction visually ("Past", "Collected on
 * <date>"); a tool result has nothing but field names, so it has to be said.
 */
export const HISTORIC_CONNECTION_NOTE =
  "PAST vs NEW records — read this before drawing any conclusion about recency. A contact with isHistoricInitialConnection: true (or an account with hasOnlyHistoricInitialConnections: true) PREDATES tracking: the relationship already existed, and the workspace's first import recorded it. Never count it as new activity, as a recent signal, as evidence of a live cycle, or as a reason the account is in market now. Its activity timestamps (lastEngaged, firstEngaged, connectionTimestamp) are deliberately null because nothing was observed; collectedDate is only when the import recorded the record, so never present collectedDate as an activity date. Rows with isHistoricInitialConnection: false are observed signals, and there collectedDate matches lastEngaged. This governs how you describe the account, not whether you work it: its priority still stands, so do not drop it or move it down in outreach for lack of a dated signal.";

/**
 * The signal-owner-vs-committee caveat, the second thing a reader of
 * these results gets wrong.
 *
 * A buying-committee entry is shaped almost exactly like a contact with a
 * signal and carries `competitors` and `engagedWith` — because those describe
 * the ACCOUNT, not the person. Handed one entry, a model read `engagedWith` as
 * something the person had done and wrote it into a cold email about someone
 * who had done nothing. The API stamps every entry with
 * contactType/hasOwnSignal; this note tells the reader what those mean and what
 * the lookalike fields do not.
 */
export const BUYING_COMMITTEE_NOTE =
  "ENGAGED CONTACTS vs BUYING COMMITTEE — what you may claim about a person depends on this. Every person carries contactType and hasOwnSignal. contactType: 'Engaged Contact' (hasOwnSignal: true) means the signal came from that person directly. contactType: 'Buying Committee' (hasOwnSignal: false) means the opposite: the person produced no signal of their own and was identified as a decision-maker at an account where signals came from other people. The trap: committee entries still carry `competitors` and an `engagedWith` value, because those describe the ACCOUNT — which competitor surfaced it, and the context behind the account's own signals (the same values appear under accountCompetitorContext). Never say or imply that a Buying Committee person did anything toward that competitor, was contacted by them, or is known to them, and never use them as evidence of intent. They are someone worth reaching out to at an account that has signals, nothing more, and they carry no timestamps, so they can never be ranked by recency.";

/**
 * Absence of committee data is not absence of a committee. The
 * block only ships when `include` asks for it, and the discovery job may simply
 * not have run for an account, so an empty array is "we have not returned any",
 * never "this company has no decision-makers".
 */
export const BUYING_COMMITTEE_ABSENCE_NOTE =
  "An empty or missing buyingCommittee means none was RETURNED — either because `include` did not request it, or because we have not discovered the account's decision-makers yet. It never means the company has none, so do not report a company as having no buying committee or no decision-makers on this basis.";

/**
 * The attribution vocabulary.
 *
 * The table answers two different questions and they are easy to conflate: WHEN
 * a meeting happened (the dates) and WHY it happened (the verdict). A reader
 * with only the dates infers causation from ordering — a meeting after a signal
 * looks caused by it — which is exactly the inference `heads_up` exists
 * to block. So the terms have to be defined, not just returned.
 *
 * The blank is part of the vocabulary: an empty verdict means no claim is being
 * made, and a reader who takes it for "no attribution was found" has turned an
 * absence of judgment into a negative finding.
 */
export const ATTRIBUTION_NOTE =
  'ATTRIBUTION — every account carries an `attribution` block answering WHY its meetings and opportunities happened, which the dates alone cannot tell you. `attribution.verdict` is one of: sourced_direct ("Sourced (Direct)": we started the outreach, the prospect replied, the meeting came off that thread); sourced_inbound ("Sourced (Drove Inbound)": we started the outreach but they came inbound on their own rather than replying, so another channel may hold the last touch); influenced (the signal did not start the outreach, but somebody reached out after it landed — help, not cause); spotted_early (no outreach followed the signal; the prospect surfaced by themselves); heads_up (the account was ALREADY being actively worked when the signal landed, so the meeting would likely have happened anyway and the signal cannot be credited); pending_analysis (a qualifying conversion we have not scored yet — a statement about our coverage, not the account). An EMPTY verdict means no claim is being made, either because there was nothing to attribute or because the account is outside the taxonomy (an existing customer, or signals too old to use); never read a blank as \'no attribution was found\'. Only sourced_direct and sourced_inbound credit us with causing the meeting: never report influenced or spotted_early as sourced pipeline. (These five were called direct_reply, driven, assisted, detected and competitive_deal before; an older record may still carry the old name, which means the same thing.) `attribution.priorRecentOutreach` is TRI-STATE — true/false when we observed the 30 days before the signal, and NULL when we could not look at all. Null is not false, and treating it as false turns an already-worked account into a claimed one.';

/**
 * Explain that the contact recommendation is an allocation from
 * the current weekly capacity plan, rather than another fit or intent score.
 */
export const BUDGETED_RECOMMENDATION_NOTE =
  "BUDGETED OUTREACH — `recommendedAction` is the outbound channel or channel combination allocated to this contact by the workspace's current weekly email, social-network, and call capacity plan. Use `recommendedChannels.socialNetwork`, `.email`, and `.call` when you need machine-readable booleans instead of parsing the label. An empty `recommendedAction` means no action was allocated to that contact in the current plan (or no current plan is available); never invent an action or interpret the blank as evidence that the person is unreachable or unqualified.";

/**
 * Job postings are collected once for each newly flagged account (older
 * accounts only when backfilled) and a workspace can turn collection off, so a
 * missing block must not read as "this company is not hiring".
 */
export const JOB_POSTINGS_NOTE =
  "JOB POSTINGS — the company's job postings from the last 24 months, each parsed for what it literally says: `competitorsMentioned` (your tracked competitors the posting names, with the quote), `systemsInUse` (software the company runs, is adopting or is moving off), `initiatives` (projects and migrations it describes; `relevantToWorkspace` marks the ones that create a need for what you sell) and `hiringManager` (the person the role reports to, when named — often a member of the wider buying committee). Every quote is copied verbatim from the posting. Postings are collected automatically once for each newly flagged account (older accounts only when backfilled), and a workspace can have collection turned off, so status `not_fetched` means not looked up, not that the company has no postings. Some postings carry only a summary of the description (`source: summary`, versus `source: full_text` for the full posting) and can miss specific systems. Every account also carries `confirmedCompetitor` (the newest job post naming one of your tracked competitors: `name`, the verbatim `quote`, the job post `url`, `title`, `datePosted`) and `confirmedProject` (the newest job post describing a concrete project what you sell would help with: `summary`, `quote`, `url`, `title`, `datePosted`); each is null when no job post qualifies. Cite the `url` as the source when you use either.";

/**
 * GET-10596 — the lead's own email and phone, which the rows now carry so a
 * caller never has to enrich someone this workspace already enriched.
 */
export const CONTACT_INFO_NOTE =
  "CONTACT DETAILS — each person carries `workEmail`, `personalEmails` (a list) and `phone`: the contact details this workspace has already enriched for that person (its workflows' contact-info step, and personal emails it has paid for). Use them directly instead of enriching the person again. A blank value means nothing has been found yet for this workspace, not that the person has none. These are the lead's own details; `contactedByOwner.email` is your teammate's address, and `recommendedChannels.email` is a channel flag, not an address.";

/**
 * JSON Schema fragments for the filters every competitor monitoring tool
 * accepts. The MCP tool definitions hand-write their JSON Schema to mirror the
 * Zod schema, so sharing the common half keeps the two in step.
 */
/**
 * The difference between "your CRM has no value here" and
 * "a background job has not fetched it yet".
 *
 * Custom column values are fetched by a background job, not at save time, so for
 * a while after someone adds a column every cell is blank. The in-app table says
 * "Syncing…" for exactly this reason; a model reading the same blank over the
 * API will otherwise report it as an empty CRM field, confidently and wrongly.
 * Both stamps are already in the response — this is what tells a reader to
 * compare them.
 */
export const CUSTOM_COLUMN_SYNC_NOTE =
  "Custom CRM columns are populated by a background sync rather than when the column is added, so a recently configured column can be legitimately blank on every account for a few hours. Before reporting a blank customColumnValues entry as \"no value in the CRM\", compare the response's top-level customColumnsUpdatedAt (when the column set was last saved) with that account's customColumnsSyncedConfigAt (the stamp the sync wrote): if the account's stamp is missing or older, the value is still being fetched — say that instead. Both come from one clock, so equal means synced. After about six hours, treat a blank as genuinely blank.";

export const COMPETITOR_MONITORING_BEST_FIT = [
  "best_fit",
  "not_best_fit"
] as const;

export const BEST_FIT_DESCRIPTION =
  'Optional: "best_fit" returns only accounts our ICP assessment marked a fit, "not_best_fit" only those it did not. Omit for both. Each account carries isBestFit and, when true, bestFitReasoning explaining the call.';

export const VIEWED_ADS_DESCRIPTION =
  "Optional: true returns only accounts the social network's ads platform showed one of the workspace's Letterdrop ad sets (needs the ads integration connected; otherwise nothing matches). Company-level: the ads platform never says which person saw an ad, and it leaves out companies with very few impressions, so an account without it is not confirmed rather than never shown. Each account carries viewedAds, adsLastShownAt and adImpressions.";

export const CUSTOM_COLUMN_VALUES_DESCRIPTION =
  'Optional: filter on the workspace\'s custom CRM columns. An object of column key to the values to match, e.g. {"salesforce:Account:Industry__c": ["Fintech"]}. Column keys are the same keys that appear in each account\'s customColumnValues; ask for include ["filter_options"] to see the configured columns and the values each one holds. A column that is no longer configured is ignored.';

export const COMPETITOR_MONITORING_FILTER_JSON_SCHEMA = {
  search_term: {
    type: "string",
    description:
      "Optional: free-text search across company name, domain, stage, reasoning, competitors and contacts"
  },
  competitors: {
    type: "array",
    items: { type: "string" },
    description: "Optional: filter by the account's competitor(s)"
  },
  stages: {
    type: "array",
    items: { type: "string", enum: [...COMPETITOR_MONITORING_STAGES] },
    description: STAGES_DESCRIPTION
  },
  priority: {
    type: "array",
    items: { type: "string", enum: [...COMPETITOR_MONITORING_PRIORITIES] },
    description: PRIORITY_DESCRIPTION
  },
  preset: {
    type: "string",
    enum: [...COMPETITOR_MONITORING_PRESETS],
    description: PRESET_DESCRIPTION
  },
  deal_status: {
    type: "array",
    items: { type: "string" },
    description: DEAL_STATUS_DESCRIPTION
  },
  account_owner: {
    type: "array",
    items: { type: "string" },
    description: "Optional: filter by account owner name"
  },
  account_owner_email: {
    type: "array",
    items: { type: "string" },
    description: ACCOUNT_OWNER_EMAIL_DESCRIPTION
  },
  deal_owner_email: {
    type: "array",
    items: { type: "string" },
    description: DEAL_OWNER_EMAIL_DESCRIPTION
  },
  outreach_status: {
    type: "array",
    items: {
      type: "string",
      enum: [...COMPETITOR_MONITORING_OUTREACH_STATUSES]
    },
    description: OUTREACH_STATUS_DESCRIPTION
  },
  attribution: {
    type: "array",
    items: {
      type: "string",
      enum: [...COMPETITOR_MONITORING_ATTRIBUTION_INPUT]
    },
    description: ATTRIBUTION_DESCRIPTION
  },
  existing_account: {
    type: "string",
    enum: [...COMPETITOR_MONITORING_EXISTING_ACCOUNT],
    description: EXISTING_ACCOUNT_DESCRIPTION
  },
  best_fit: {
    type: "string",
    enum: [...COMPETITOR_MONITORING_BEST_FIT],
    description: BEST_FIT_DESCRIPTION
  },
  viewed_ads: {
    type: "boolean",
    description: VIEWED_ADS_DESCRIPTION
  },
  custom_column_values: {
    type: "object",
    additionalProperties: { type: "array", items: { type: "string" } },
    description: CUSTOM_COLUMN_VALUES_DESCRIPTION
  },
  company_size: {
    type: "array",
    items: { type: "string" },
    description: "Optional: filter by company size bucket"
  },
  location: {
    type: "array",
    items: { type: "string" },
    description: "Optional: filter by company country"
  },
  last_activity_within_days: {
    type: "number",
    description:
      "Optional: only accounts whose last activity falls within this many days"
  },
  last_activity_start_date: {
    type: "string",
    description: "Optional: ISO datetime lower bound for last activity"
  },
  last_activity_end_date: {
    type: "string",
    description: "Optional: ISO datetime upper bound for last activity"
  },
  sort_field: {
    type: "string",
    enum: [...COMPETITOR_MONITORING_SORT_FIELDS],
    description: SORT_FIELD_DESCRIPTION
  },
  sort_order: {
    type: "string",
    enum: [...COMPETITOR_MONITORING_SORT_ORDERS],
    description: "Optional: ASC or DESC (default DESC)"
  }
} as const;

export interface CompetitorMonitoringFilterArgs {
  competitors?: string[];
  stages?: readonly string[];
  priority?: readonly string[];
  confidence?: string;
  preset?: string;
  deal_status?: string[];
  account_owner?: string[];
  account_owner_email?: string[];
  deal_owner_email?: string[];
  outreach_status?: readonly string[];
  attribution?: readonly string[];
  existing_account?: string;
  best_fit?: string;
  viewed_ads?: boolean;
  custom_column_values?: Record<string, string[]>;
  company_size?: string[];
  location?: string[];
  last_activity_within_days?: number;
  last_activity_start_date?: string;
  last_activity_end_date?: string;
}

/**
 * Turn the tool's snake_case arguments into the `filters` object the API takes.
 * The backend accepts either casing, but sending snake_case keeps the wire
 * format matching what the tool schema advertises.
 */
export function buildCompetitorMonitoringFilters(
  args: CompetitorMonitoringFilterArgs
): Record<string, unknown> {
  return {
    ...(args.competitors?.length ? { competitors: args.competitors } : {}),
    ...(args.stages?.length ? { stages: args.stages } : {}),
    // `confidence` is the deprecated spelling of `priority`; the backend still
    // accepts it, so pass whichever the caller used.
    ...(args.priority?.length
      ? { priority: args.priority }
      : args.confidence
        ? { priority: args.confidence }
        : {}),
    ...(args.preset ? { preset: args.preset } : {}),
    ...(args.deal_status?.length ? { deal_status: args.deal_status } : {}),
    ...(args.account_owner?.length
      ? { account_owner: args.account_owner }
      : {}),
    ...(args.account_owner_email?.length
      ? { account_owner_email: args.account_owner_email }
      : {}),
    ...(args.deal_owner_email?.length
      ? { deal_owner_email: args.deal_owner_email }
      : {}),
    ...(args.outreach_status?.length
      ? { outreach_status: args.outreach_status }
      : {}),
    ...(args.attribution?.length
      ? { attribution: normalizeAttributionValues(args.attribution) }
      : {}),
    ...(args.existing_account
      ? { existing_account: args.existing_account }
      : {}),
    ...(args.best_fit ? { best_fit: args.best_fit } : {}),
    ...(args.viewed_ads === true ? { viewed_ads: true } : {}),
    ...(args.custom_column_values &&
    Object.keys(args.custom_column_values).length
      ? { custom_column_values: args.custom_column_values }
      : {}),
    ...(args.company_size?.length ? { company_size: args.company_size } : {}),
    ...(args.location?.length ? { location: args.location } : {}),
    ...(args.last_activity_within_days !== undefined
      ? { last_activity_within_days: args.last_activity_within_days }
      : {}),
    ...(args.last_activity_start_date
      ? { last_activity_start_date: args.last_activity_start_date }
      : {}),
    ...(args.last_activity_end_date
      ? { last_activity_end_date: args.last_activity_end_date }
      : {})
  };
}

/**
 * The channel vocabulary this server publishes. Anything else is a wire detail
 * of the upstream API and is folded into `socialNetwork` before it reaches a
 * client.
 */
const NEUTRAL_CHANNEL_KEYS = ["socialNetwork", "email", "call"] as const;

const CHANNEL_LABELS: Record<string, string> = {
  socialNetwork: "Social Network",
  email: "Email",
  call: "Call"
};

/** A label built only from the vocabulary above, in any combination. */
const NEUTRAL_LABEL_PATTERN =
  /^(?:Social Network|Email|Call)(?:\s*[+/&,]\s*(?:Social Network|Email|Call))*$/i;

type NormalizedChannels = Record<string, unknown>;

/**
 * Fold the upstream channel map onto the published keys.
 *
 * An ALLOWLIST: `email` and `call` pass through, and every other key is treated
 * as the social channel. Matching a known key by name would be the obvious
 * alternative and it is the wrong shape — a key this server has not heard of
 * would then pass straight through to the client, which is how an upstream
 * rename becomes a published field nobody reviewed.
 */
function normalizeRecommendedChannels(
  channels: Record<string, unknown>
): NormalizedChannels {
  const normalized: NormalizedChannels = {};
  let social: unknown;

  for (const [key, value] of Object.entries(channels)) {
    if (key === "email" || key === "call") {
      normalized[key] = value;
      continue;
    }
    if (key === "socialNetwork") {
      social = value;
      continue;
    }
    // An unrecognised key is the social channel under an upstream name.
    if (social === undefined || social === false) {
      social = value;
    }
  }

  if (social !== undefined) {
    normalized.socialNetwork = social;
  }

  return normalized;
}

/** "Social Network + Call", built from the booleans rather than parsed. */
function labelFromChannels(channels: NormalizedChannels): string {
  return NEUTRAL_CHANNEL_KEYS.filter((key) => channels[key] === true)
    .map((key) => CHANNEL_LABELS[key])
    .join(" + ");
}

const JOB_POSTING_SOURCES = ["full_text", "summary"];

/**
 * A job posting's `source` is an allowlist, like the channel keys: the two
 * published values pass through, and any other upstream value is published as
 * `summary`. Claiming less completeness than a posting has is the safe error;
 * claiming more would let an agent treat a missing system as absent.
 */
function normalizeJobPosting(posting: unknown): unknown {
  const normalizedPosting = normalizeCompetitorMonitoringResponse(posting);
  if (
    !normalizedPosting ||
    typeof normalizedPosting !== "object" ||
    Array.isArray(normalizedPosting)
  ) {
    return normalizedPosting;
  }
  const postingFields = normalizedPosting as Record<string, unknown>;
  if (
    postingFields.source === undefined ||
    postingFields.source === null ||
    JOB_POSTING_SOURCES.includes(postingFields.source as string)
  ) {
    return postingFields;
  }
  return { ...postingFields, source: "summary" };
}

/**
 * Keep the competitor-monitoring response aligned with the published
 * vocabulary while preserving every other field returned by the API.
 *
 * `recommendedAction` is the upstream UI label. It is republished only when it
 * is already built from the vocabulary above; otherwise it is rebuilt from
 * `recommendedChannels`, which is the machine-readable truth and says the same
 * thing. Rebuilding rather than rewriting is what makes this fail closed: an
 * upstream label this server has never seen cannot reach a client intact.
 */
export function normalizeCompetitorMonitoringResponse<T>(value: T): T {
  if (Array.isArray(value)) {
    return value.map((item) =>
      normalizeCompetitorMonitoringResponse(item)
    ) as T;
  }

  if (!value || typeof value !== "object") {
    return value;
  }

  const source = value as Record<string, unknown>;
  const normalized: Record<string, unknown> = {};

  const rawChannels = source.recommendedChannels;
  const channels =
    rawChannels &&
    typeof rawChannels === "object" &&
    !Array.isArray(rawChannels)
      ? normalizeRecommendedChannels(rawChannels as Record<string, unknown>)
      : null;

  for (const [key, nestedValue] of Object.entries(source)) {
    if (key === "recommendedChannels" && channels) {
      normalized[key] = channels;
      continue;
    }

    if (key === "recommendedAction" && typeof nestedValue === "string") {
      const label = nestedValue.trim();
      if (!label || NEUTRAL_LABEL_PATTERN.test(label)) {
        normalized[key] = label;
        continue;
      }
      const rebuilt = channels ? labelFromChannels(channels) : "";
      // No channels to rebuild from means there is nothing safe to publish.
      // Omit the field rather than assert an allocation that may be wrong.
      if (rebuilt) {
        normalized[key] = rebuilt;
      }
      continue;
    }

    if (key === "jobPostings" && Array.isArray(nestedValue)) {
      normalized[key] = nestedValue.map(normalizeJobPosting);
      continue;
    }

    normalized[key] = normalizeCompetitorMonitoringResponse(nestedValue);
  }

  return normalized as T;
}
