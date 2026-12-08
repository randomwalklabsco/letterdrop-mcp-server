import assert from "node:assert/strict";
import test from "node:test";

import {
  LetterboxClient,
  toApiV2RetryDelaySeconds
} from "../dist/client/letterbox-client.js";
import {
  COMPETITOR_API_V2_METRICS,
  fromCompetitorApiV2Account,
  profileUrlKeysOf,
  recommendedChannelKeysOf,
  toCompetitorAnalyticsPeriod,
  toCompetitorAnalyticsQuery,
  toCompetitorApiV2AccountsQuery,
  toCompetitorApiV2FilterParams,
  toCompetitorSummary,
  withVendorFieldNames
} from "../dist/client/competitor-monitoring-v2.js";

// The competitor tools read the published API v2, which speaks the
// webhook's vocabulary. These pin the translation both ways and the HTTP calls
// the client makes.

function clientWith(http) {
  const client = new LetterboxClient({
    apiUrl: "http://letterbox.test",
    accessToken: "token"
  });
  client.client = http;
  return client;
}

function recordingHttp(responses) {
  const calls = [];
  const respond = (method, url, config) => {
    calls.push({ method, url, config });
    const path = url.split("?")[0];
    const response = responses[`${method} ${path}`];
    if (response instanceof Error) return Promise.reject(response);
    return Promise.resolve({ data: response });
  };
  return {
    calls,
    get: (url, config) => respond("GET", url, config)
  };
}

const queryOf = (url) => new URLSearchParams(url.split("?")[1] || "");

const V2_ACCOUNT = {
  account_id: "domain:acme.com",
  company_name: "Acme",
  company_domain: "acme.com",
  company_hq_country: "US",
  account_vendors: "HubSpot, G2",
  account_vendor_cycle_stage: "Early Stage",
  account_priority: "High",
  account_signal_freshness: "Recent",
  account_icp_fit: true,
  account_viewed_ads: true,
  account_ads_last_shown_at: "2026-11-09",
  account_ad_impressions: 1240,
  crm_account_url: "https://crm/acme",
  crm_has_open_opp: true,
  crm_latest_opp_stage: "Discovery",
  crm_is_customer: false,
  outreach_any_replied: true,
  outreach_before_signal: null,
  crm_custom_fields: { "hubspot:company:Tier": ["A"] },
  account_contact_count: 1,
  contacts: [
    {
      contact_name: "Jane Doe",
      contact_job_title: "CFO",
      contact_network_url: "https://profiles.example.com/in/jane-doe",
      contact_work_email: "jane@acme.com",
      contact_type: "Signal Contact",
      contact_role: "champion",
      contact_bucket: "strong",
      signal_freshness: "Recent",
      recommended_channels: "Social Network + Call",
      recommended_network: true,
      recommended_call: true,
      recommended_email: false,
      outreach_contacted: true,
      outreach_replied: false,
      contact_first_signal_date: "2026-10-02",
      contact_latest_signal_date: "2026-10-28",
      signals: [
        {
          signal_id: "s1",
          signal_type: "Comment",
          signal_summary: "Commented on a post by an AE at HubSpot",
          signal_freshness: "Recent",
          signal_date: "2026-10-28",
          signal_recorded_date: "2026-10-28",
          vendor_name: "HubSpot",
          vendor_rep_title: "AE"
        }
      ]
    }
  ],
  buying_committee: [
    { contact_name: "Sam", contact_type: "Buying Committee", signals: [] }
  ]
};

const ACCOUNTS = {
  data: { accounts: [V2_ACCOUNT] },
  pagination: { total: 40, has_more: true, next_cursor: "c" },
  meta: {
    api_version: "2",
    data_as_of: "2026-10-30T00:00:00.000Z",
    cache: "hit"
  }
};

test("translates the tools' filter vocabulary into v2's parameters and values", () => {
  const pairs = toCompetitorApiV2FilterParams({
    competitors: ["Common Room, Inc."],
    stages: ["early_stage", "previously_aware_of_competitor"],
    priority: ["high", "low"],
    deal_status: ["Discovery"],
    account_owner: ["Ann"],
    outreach_status: ["reached_out", "__no_outreach__", "existing_customer"],
    existing_account: "net_new",
    // GET-10857 — a stray stale filter is never forwarded.
    stale: false,
    best_fit: "best_fit",
    viewed_ads: true,
    custom_column_values: { "hubspot:company:Tier": ["A", "B"] },
    location: ["United States"],
    last_activity_within_days: 30
  });
  assert.deepEqual(pairs, [
    ["account_vendors", "Common Room, Inc."],
    ["account_vendor_cycle_stage", "Early Stage"],
    ["account_vendor_cycle_stage", "Historical"],
    ["account_priority", "High"],
    ["account_priority", "Nurture"],
    ["crm_latest_opp_stage", "Discovery"],
    ["crm_account_owner_name", "Ann"],
    ["crm_is_customer", "true"],
    ["outreach_status", "reached_out"],
    ["outreach_status", "not_reached_out"],
    ["crm_has_account", "false"],
    ["account_icp_fit", "true"],
    ["account_viewed_ads", "true"],
    ["crm_custom_fields[hubspot:company:Tier]", "A"],
    ["crm_custom_fields[hubspot:company:Tier]", "B"],
    ["company_hq_country", "United States"],
    ["latest_signal_within_days", "30"]
  ]);
});

test("no opportunity is crm_has_opp=false", () => {
  assert.deepEqual(
    toCompetitorApiV2FilterParams({ deal_status: ["__no_opportunity__"] }),
    [["crm_has_opp", "false"]]
  );
});

test("builds the accounts query, always asking for contact info", () => {
  const pairs = toCompetitorApiV2AccountsQuery({
    limit: 100,
    offset: 200,
    searchTerm: "acme",
    include: ["contacts", "engagements", "buying_committee", "summary"],
    sortField: "dealCloseDate",
    sortOrder: "ASC",
    maxContactsPerAccount: 5
  });
  assert.deepEqual(pairs, [
    ["search", "acme"],
    ["sort", "crm_latest_opp_close_date"],
    ["order", "asc"],
    ["include", "contacts,buying_committee,contact_info"],
    ["max_contacts_per_account", "5"],
    ["page_size", "100"],
    ["offset", "200"]
  ]);
});

// GET-10991 — an account the migration has not rewritten yet still reads in
// the current labels.
test("maps an old account verdict to its current label", () => {
  const row = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    outreach_attribution: "driven"
  });
  assert.equal(row.attribution.verdict, "sourced_inbound");
});

test("sends old and new attribution filter values once, in the new labels", () => {
  assert.deepEqual(
    toCompetitorApiV2FilterParams({ attribution: ["assisted", "influenced"] }),
    [["outreach_attribution", "influenced"]]
  );
});

test("maps a v2 account back to the row the tools return", () => {
  const row = fromCompetitorApiV2Account(V2_ACCOUNT);
  assert.equal(row.companyKey, "domain:acme.com");
  assert.deepEqual(row.competitors, ["HubSpot", "G2"]);
  assert.equal(row.priority, "high");
  // GET-10857 — stale is internal-only, so the row carries no staleness.
  assert.equal("isStale" in row, false);
  assert.equal(row.stage, "early_stage");
  assert.equal(row.stageLabel, "Early Stage");
  assert.equal(row.isBestFit, true);
  // GET-10882
  assert.equal(row.viewedAds, true);
  assert.equal(row.adImpressions, 1240);
  assert.ok(row.adsLastShownAt);
  assert.equal(row.dealStatus, "Discovery");
  assert.equal(row.latestOpportunityIsClosed, false);
  assert.equal(row.existingAccount, true);
  assert.equal(row.hasReply, true);
  assert.equal(row.attribution.priorRecentOutreach, null);
  assert.deepEqual(row.customColumnValues, { "hubspot:company:Tier": ["A"] });
  const [contact] = row.contacts;
  assert.equal(contact.vanityName, "jane-doe");
  assert.equal(contact.workEmail, "jane@acme.com");
  assert.equal(contact.profileUrl, "https://profiles.example.com/in/jane-doe");
  assert.equal(contact.recommendedAction, "Social Network + Call");
  // Channel flags are read by shape: whatever recommended_<channel> carries.
  assert.deepEqual(contact.recommendedChannels, {
    network: true,
    call: true,
    email: false
  });
  assert.deepEqual(contact.engagedWith, {
    name: "",
    jobTitle: "AE",
    companyName: "HubSpot",
    type: "engagement",
    engagementType: "comment"
  });
  assert.deepEqual(contact.competitors, ["HubSpot"]);
  assert.equal(contact.lastActivity, "Commented on a post by an AE at HubSpot");
  assert.equal(contact.engagements[0].activityId, "s1");
  assert.equal(row.buyingCommittee[0].hasOwnSignal, false);
  assert.deepEqual(row.buyingCommittee[0].competitors, ["HubSpot", "G2"]);
});

test("reads signal_recorded_date, signal_content_source_url and Signal Contact", () => {
  const [contact] = V2_ACCOUNT.contacts;
  const [signal] = contact.signals;
  const read = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    contacts: [
      {
        ...contact,
        signals: [
          {
            ...signal,
            signal_date: "",
            signal_recorded_date: "2026-10-27",
            signal_content_source_url: "https://example.com/content/1"
          }
        ]
      }
    ]
  }).contacts[0];
  assert.equal(read.contactType, "Engaged Contact");
  assert.equal(read.engagements[0].postUrl, "https://example.com/content/1");
  assert.equal(
    String(read.engagements[0].activityOn).slice(0, 10),
    "2026-10-27"
  );
});

// Letterbox returned signal_post_url / signal_collected_date / Engaged Contact
// before the v2 naming review. The tools read the new names first and fall
// back to those, so either deploy order maps the same row.
test("an old-name payload and a new-name payload map to the same row", () => {
  const [contact] = V2_ACCOUNT.contacts;
  const { signal_recorded_date: _recorded, ...unnamedSignal } =
    contact.signals[0];
  const withSignal = (contactFields, signalFields) =>
    fromCompetitorApiV2Account({
      ...V2_ACCOUNT,
      contacts: [
        {
          ...contact,
          ...contactFields,
          signals: [{ ...unnamedSignal, signal_date: "", ...signalFields }]
        }
      ]
    }).contacts[0];
  const oldNames = withSignal(
    { contact_type: "Engaged Contact" },
    {
      signal_collected_date: "2026-10-27",
      signal_post_url: "https://example.com/content/1"
    }
  );
  const newNames = withSignal(
    { contact_type: "Signal Contact" },
    {
      signal_recorded_date: "2026-10-27",
      signal_content_source_url: "https://example.com/content/1"
    }
  );
  for (const mapped of [oldNames, newNames]) {
    assert.equal(mapped.contactType, "Engaged Contact");
    assert.equal(
      mapped.engagements[0].postUrl,
      "https://example.com/content/1"
    );
    assert.equal(
      String(mapped.engagements[0].activityOn).slice(0, 10),
      "2026-10-27"
    );
    assert.equal(mapped.engagements[0].isHistoric, true);
  }
});

test("a legacy Stale historic signal with the old date name still reads as historic", () => {
  const [contact] = V2_ACCOUNT.contacts;
  const { signal_recorded_date: _recorded, ...unnamedSignal } =
    contact.signals[0];
  const row = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    account_signal_freshness: "Stale",
    contacts: [
      {
        ...contact,
        signal_freshness: "Stale",
        contact_latest_signal_date: "",
        signals: [
          {
            ...unnamedSignal,
            signal_type: "Connection",
            signal_freshness: "Stale",
            signal_date: "",
            signal_collected_date: "2026-10-30"
          }
        ]
      }
    ]
  });
  assert.equal(row.hasOnlyHistoricInitialConnections, true);
  assert.equal(row.contacts[0].isHistoricInitialConnection, true);
  assert.equal(row.contacts[0].engagements[0].isHistoric, true);
  assert.equal(row.contacts[0].engagements[0].activityOn, "2026-10-30");
});

test("GET-10915: a row with only the new names reads the same as the old ones", () => {
  const [contact] = V2_ACCOUNT.contacts;
  const {
    contact_bucket: _bucket,
    signal_freshness: _contactFreshness,
    ...renamedContact
  } = contact;
  const {
    signal_freshness: _signalFreshness,
    signal_recorded_date: _recorded,
    ...renamedSignal
  } = contact.signals[0];
  const { account_signal_freshness: _accountFreshness, ...renamedAccount } =
    V2_ACCOUNT;
  const row = fromCompetitorApiV2Account({
    ...renamedAccount,
    account_signal_is_historic: true,
    contacts: [
      {
        ...renamedContact,
        contact_fit: "Potential fit",
        signal_is_historic: true,
        contact_latest_signal_date: "",
        signals: [
          {
            ...renamedSignal,
            signal_type: "Connection",
            signal_is_historic: true,
            signal_date: "",
            signal_collected_date: "2026-10-30"
          }
        ]
      }
    ]
  });
  assert.equal(row.hasOnlyHistoricInitialConnections, true);
  assert.equal(row.contacts[0].contactBucket, "potential");
  assert.equal(row.contacts[0].isHistoricInitialConnection, true);
  assert.equal(row.contacts[0].engagements[0].isHistoric, true);
  assert.equal(row.contacts[0].engagements[0].activityOn, "2026-10-30");
});

test("the table read calls GET /api/v2/accounts and returns the tools' shape", async () => {
  const http = recordingHttp({ "GET /api/v2/accounts": ACCOUNTS });
  const data = await clientWith(http).getCompetitorMonitoringAccounts({
    limit: 25,
    offset: 0,
    include: ["contacts", "buying_committee"],
    priorityMode: "display"
  });

  assert.equal(http.calls.length, 1);
  assert.equal(
    queryOf(http.calls[0].url).get("include"),
    "contacts,buying_committee,contact_info"
  );
  assert.equal(data.totalRecords, 40);
  assert.equal(data.accounts[0].companyKey, "domain:acme.com");
  assert.equal(data.accounts[0].contacts[0].workEmail, "jane@acme.com");
  assert.equal(data.summary, undefined);
});

test("summary reads every analytics metric, the first alone, and merges them", async () => {
  const metricResponses = Object.fromEntries(
    Object.keys(COMPETITOR_API_V2_METRICS).map((metric) => [
      `GET /api/v2/analytics/${metric}`,
      { data: {} }
    ])
  );
  metricResponses["GET /api/v2/analytics/priority-breakdown"] = {
    data: { high_priority_count: 3, nurture_priority_count: 9 }
  };
  metricResponses["GET /api/v2/analytics/deals-and-meetings"] = {
    data: {
      // GET-10991 — old and new keys from one response (an older deploy, or a
      // summary it cached) fold into the new labels.
      attribution_label_counts: {
        meetings: { sourced_direct: 2, direct_reply: 1, detected: 3 },
        label_order: ["direct_reply", "sourced_direct", "detected"]
      }
    }
  };
  const http = recordingHttp({
    "GET /api/v2/accounts": ACCOUNTS,
    "GET /api/v2/fields": {
      data: {
        object: "account",
        keys: [
          { key: "account_vendors", values: ["HubSpot"] },
          { key: "crm_latest_opp_stage", values: ["Discovery"] },
          { key: "crm_account_owner_name", values: ["Ann"] },
          {
            key: "crm_custom_fields",
            custom_fields: [
              {
                key: "hubspot:company:Tier",
                crm_type: "hubspot",
                object_type: "company",
                name: "Tier",
                label: "Tier",
                values: ["A", "B"]
              }
            ]
          }
        ],
        connected_crms: ["hubspot"]
      }
    },
    ...metricResponses
  });
  const data = await clientWith(http).getCompetitorMonitoringAccounts({
    include: ["summary", "filter_options", "custom_columns"],
    filters: { priority: ["high"] }
  });

  const fieldsCall = http.calls.find((call) => call.url === "/api/v2/fields");
  assert.deepEqual(fieldsCall.config.params, { object: "account" });
  const metricCalls = http.calls.filter((call) =>
    call.url.startsWith("/api/v2/analytics/")
  );
  assert.equal(
    metricCalls.length,
    Object.keys(COMPETITOR_API_V2_METRICS).length
  );
  metricCalls.forEach((call) => {
    assert.equal(queryOf(call.url).get("account_priority"), "High");
    assert.match(queryOf(call.url).get("start_date"), /^\d{4}-\d{2}-\d{2}$/);
    assert.match(queryOf(call.url).get("end_date"), /^\d{4}-\d{2}-\d{2}$/);
  });
  assert.deepEqual(data.summary, {
    attributionLabelCounts: {
      meetings: { sourced_direct: 3, spotted_early: 3 },
      labelOrder: ["sourced_direct", "spotted_early"]
    },
    highConfidenceCount: 3,
    nurtureCount: 9
  });
  assert.deepEqual(data.trackedCompetitorDomains, ["HubSpot"]);
  assert.deepEqual(data.availableDealStatuses, [{ status: "Discovery" }]);
  assert.deepEqual(data.availableDealOwners, ["Ann"]);
  assert.deepEqual(data.customColumnOptions, {
    "hubspot:company:Tier": ["A", "B"]
  });
  assert.equal(data.customColumns[0].crmType, "hubspot");
  assert.equal(data.connectedCrmType, "hubspot");
});

test("details by domain resolve through v2 lookup, then read only the asked-for blocks", async () => {
  const http = recordingHttp({
    "GET /api/v2/accounts/lookup": {
      data: { account: { account_id: "domain:acme.com", company_name: "Acme" } }
    },
    "GET /api/v2/accounts/domain%3Aacme.com/buying-committee": {
      data: {
        account_id: "domain:acme.com",
        buying_committee: [
          { contact_name: "CFO", contact_type: "Buying Committee" }
        ]
      }
    }
  });
  const details = await clientWith(http).getCompetitorMonitoringAccountDetails({
    companyDomain: "acme.com",
    include: ["buying_committee"]
  });
  assert.deepEqual(
    http.calls.map((call) => call.url),
    [
      "/api/v2/accounts/lookup",
      "/api/v2/accounts/domain%3Aacme.com/buying-committee"
    ]
  );
  assert.deepEqual(http.calls[0].config.params, {
    domain: "acme.com",
    fields: "company_name,company_domain,crm_account_url",
    include: ""
  });
  assert.deepEqual(http.calls[1].config.params, { include: "contact_info" });
  assert.equal(details.found, true);
  assert.equal(details.companyKey, "domain:acme.com");
  assert.equal(details.companyName, "Acme");
  assert.equal(details.buyingCommittee[0].name, "CFO");
});

test("details rebuild outreach, opportunities, signals and job postings", async () => {
  const http = recordingHttp({
    "GET /api/v2/accounts/domain%3Aacme.com": {
      data: { account: { ...V2_ACCOUNT, buying_committee: undefined } }
    },
    "GET /api/v2/accounts/domain%3Aacme.com/outreach": {
      data: {
        account_id: "domain:acme.com",
        outreach_started: true,
        outreach_any_replied: true,
        // GET-10991 — an API deploy older than the label rename sends the old
        // name; the tool reports the new one.
        outreach_attribution: "direct_reply",
        outreach_counts: { outbound_emails: 2 },
        outreach_timeline: { signal_date: "2026-10-20" },
        contact_activity: [
          { contact_name: "Jane", contact_work_email: "jane@acme.com" }
        ],
        activities: [
          { activity_type: "meeting", outreach_attribution: "direct_reply" }
        ],
        activity_total: 3
      }
    },
    "GET /api/v2/accounts/domain%3Aacme.com/opportunities": {
      data: {
        opportunities: [
          {
            crm_opp_id: "1",
            crm_opp_amount: 24000,
            outreach_attribution: "competitive_deal"
          }
        ]
      }
    },
    "GET /api/v2/accounts/domain%3Aacme.com/buying-committee": {
      data: { buying_committee: [] }
    },
    "GET /api/v2/accounts/domain%3Aacme.com/job-postings": {
      data: {
        job_postings_status: "complete",
        job_postings_count: 1,
        job_postings: [{ job_title: "RevOps", job_url: "https://jobs/1" }]
      }
    }
  });
  const details = await clientWith(http).getCompetitorMonitoringAccountDetails({
    companyKey: "domain:acme.com",
    activityLimit: 20
  });
  assert.equal(details.crmOutreach.replied, true);
  assert.deepEqual(details.crmOutreach.signalCounts, { outboundEmails: 2 });
  assert.equal(details.attributionVerdict, "sourced_direct");
  assert.equal(details.outreachTimeline.signalAt, "2026-10-20");
  assert.equal(details.contactActivity[0].email, "jane@acme.com");
  assert.equal(
    details.activities[0].activityDetails.attribution.label,
    "sourced_direct"
  );
  assert.equal(details.totalActivities, 3);
  assert.equal(details.activityLimit, 20);
  assert.deepEqual(details.signals, [
    {
      signalType: "engagement",
      engagementType: "comment",
      activityOn: "2026-10-28",
      isHistoric: false
    }
  ]);
  assert.deepEqual(details.opportunities[0], {
    dealId: "1",
    name: "",
    stage: "",
    amount: 24000,
    pipeline: "",
    createdOn: null,
    closeOn: null,
    isClosed: null,
    attributionLabel: "heads_up",
    attributionReasoning: ""
  });
  assert.equal(details.jobPostingsSummary.postingCount, 1);
  assert.equal(details.jobPostings[0].title, "RevOps");
  const accountCall = http.calls.find(
    (call) => call.url === "/api/v2/accounts/domain%3Aacme.com"
  );
  assert.equal(
    accountCall.config.params.fields,
    "company_name,company_domain,crm_account_url,contacts.signals"
  );
});

test("an unknown company is still found:false, not an error", async () => {
  const notFound = Object.assign(
    new Error("Request failed with status code 404"),
    {
      isAxiosError: true,
      response: {
        status: 404,
        data: { error: { code: "account_not_found", message: "No account" } }
      }
    }
  );
  const http = recordingHttp({ "GET /api/v2/accounts/lookup": notFound });
  const details = await clientWith(http).getCompetitorMonitoringAccountDetails({
    companyName: "Nobody Inc"
  });
  assert.deepEqual(details, {
    found: false,
    companyKey: "",
    companyName: "Nobody Inc",
    companyDomain: ""
  });
});

test("a router 404 (unknown route, v2 not deployed) is an error, not found:false", async () => {
  const routeMissing = Object.assign(
    new Error("Request failed with status code 404"),
    {
      isAxiosError: true,
      response: {
        status: 404,
        data: {
          error: {
            code: "not_found",
            message: "No route GET /api/v2/accounts/lookup"
          }
        }
      }
    }
  );
  const http = recordingHttp({ "GET /api/v2/accounts/lookup": routeMissing });
  await assert.rejects(
    clientWith(http).getCompetitorMonitoringAccountDetails({
      companyName: "Acme"
    }),
    /No route GET/
  );
});

test("a short v2 429 is retried once; a long one, a retried one or a v1 one is not", () => {
  const rateLimited = ({
    retryAfter,
    url = "/api/v2/accounts",
    apiV2Retried = false
  }) =>
    Object.assign(new Error("Request failed with status code 429"), {
      isAxiosError: true,
      config: { url, apiV2Retried },
      response: { status: 429, headers: { "retry-after": retryAfter } }
    });
  assert.equal(toApiV2RetryDelaySeconds(rateLimited({ retryAfter: "12" })), 12);
  assert.equal(
    toApiV2RetryDelaySeconds(rateLimited({ retryAfter: "45" })),
    null
  );
  assert.equal(
    toApiV2RetryDelaySeconds(
      rateLimited({ retryAfter: "12", apiV2Retried: true })
    ),
    null
  );
  assert.equal(
    toApiV2RetryDelaySeconds(
      rateLimited({ retryAfter: "12", url: "/api/v1/other" })
    ),
    null
  );
  assert.equal(toApiV2RetryDelaySeconds(new Error("boom")), null);
});

test("a row still carrying a pre-GET-10857 Stale reads its historic signals as historic", () => {
  const historicContact = {
    ...V2_ACCOUNT.contacts[0],
    signal_freshness: "Stale",
    contact_latest_signal_date: "",
    signals: [
      {
        ...V2_ACCOUNT.contacts[0].signals[0],
        signal_type: "Connection",
        signal_freshness: "Stale",
        signal_date: "",
        signal_recorded_date: "2026-10-30"
      }
    ]
  };
  const row = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    account_signal_freshness: "Stale",
    contacts: [historicContact]
  });
  assert.equal("isStale" in row, false);
  assert.equal(row.hasOnlyHistoricInitialConnections, true);
  assert.equal(row.contacts[0].isHistoricInitialConnection, true);
  assert.equal(row.contacts[0].engagements[0].isHistoric, true);
  assert.equal(row.contacts[0].engagements[0].activityOn, "2026-10-30");

  // A dated signal on the same account is not historic.
  const dated = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    account_signal_freshness: "Stale"
  });
  assert.equal(dated.hasOnlyHistoricInitialConnections, false);
  assert.equal(dated.contacts[0].isHistoricInitialConnection, false);
  assert.equal(dated.contacts[0].engagements[0].isHistoric, false);
});

// The published v2 Contact catalog's field names (the network's own name
// written as "network"). A new field that matches either shape fails here.
const V2_CONTACT_CATALOG_FIELDS = [
  "contact_name",
  "contact_job_title",
  "contact_network_url",
  "contact_work_email",
  "contact_phone_number",
  "contact_type",
  "contact_role",
  "contact_bucket",
  "contact_buying_committee_role",
  "contact_first_signal_date",
  "contact_latest_signal_date",
  "signal_freshness",
  "recommended_channels",
  "recommended_email",
  "recommended_network",
  "recommended_call",
  "outreach_contacted",
  "outreach_replied",
  "outreach_contacted_by_name",
  "outreach_contacted_by_email",
  "signals"
];

test("the Contact catalog has exactly one profile URL and three channel flags", () => {
  const contact = Object.fromEntries(
    V2_CONTACT_CATALOG_FIELDS.map((key) => [
      key,
      key.startsWith("recommended_") && key !== "recommended_channels"
        ? true
        : "x"
    ])
  );
  assert.deepEqual(profileUrlKeysOf(contact), ["contact_network_url"]);
  assert.deepEqual(recommendedChannelKeysOf(contact), [
    "recommended_call",
    "recommended_email",
    "recommended_network"
  ]);
  // Contact info fields of the same shape are never the profile.
  assert.deepEqual(
    profileUrlKeysOf({
      ...contact,
      contact_work_url: "https://acme.com",
      contact_phone_url: "tel:1"
    }),
    ["contact_network_url"]
  );
});

test("a profile URL without an /in/ handle has no vanity name", () => {
  const row = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    contacts: [
      {
        ...V2_ACCOUNT.contacts[0],
        contact_network_url: "https://profiles.example.com/company/acme"
      }
    ]
  });
  assert.equal(row.contacts[0].vanityName, "");
});

test("a v2 rate limit surfaces its message and Retry-After", async () => {
  const limited = Object.assign(
    new Error("Request failed with status code 429"),
    {
      isAxiosError: true,
      response: {
        status: 429,
        headers: { "retry-after": "12" },
        data: { error: { code: "rate_limited", message: "Slow down." } }
      }
    }
  );
  const http = recordingHttp({ "GET /api/v2/accounts": limited });
  await assert.rejects(
    clientWith(http).getCompetitorMonitoringAccounts({}),
    /Slow down\. \(Retry-After: 12s\)/
  );
});

test("analytics always report on two dates, never a rolling window", () => {
  const today = "2026-11-04";
  assert.deepEqual(
    toCompetitorAnalyticsPeriod(
      { summaryStartDate: "2026-10-01", summaryEndDate: "2026-10-31" },
      today
    ),
    { start_date: "2026-10-01", end_date: "2026-10-31" }
  );
  assert.deepEqual(
    toCompetitorAnalyticsPeriod(
      { filters: { last_activity_within_days: 30 } },
      today
    ),
    { start_date: "2026-10-06", end_date: "2026-11-04" }
  );
  assert.deepEqual(
    toCompetitorAnalyticsPeriod(
      {
        filters: {
          last_activity_start_date: "2026-08-01T00:00:00.000Z",
          last_activity_end_date: "2026-09-30T23:59:59.999Z"
        }
      },
      today
    ),
    { start_date: "2026-08-01", end_date: "2026-09-30" }
  );
  assert.deepEqual(toCompetitorAnalyticsPeriod({}, today), {
    start_date: "2026-05-09",
    end_date: "2026-11-04"
  });

  const query = toCompetitorAnalyticsQuery(
    {
      filters: { last_activity_within_days: 30, priority: ["high"] },
      searchTerm: "acme"
    },
    today
  );
  assert.deepEqual(query, [
    ["start_date", "2026-10-06"],
    ["end_date", "2026-11-04"],
    ["account_priority", "High"],
    ["search", "acme"]
  ]);
});

test("the summary carries its period and rebuilds the coverage object", () => {
  const summary = toCompetitorSummary({
    "pipeline-coverage": {
      data: {
        period: { start_date: "2026-08-01", end_date: "2026-10-31" },
        total_open_opportunities: 200,
        opportunity_count: 20,
        opportunity_percent: 10
      }
    }
  });
  assert.deepEqual(summary, {
    period: { startDate: "2026-08-01", endDate: "2026-10-31" },
    competitorOpportunityCoverage: {
      totalOpenOpportunities: 200,
      opportunityCount: 20,
      opportunityPercent: 10
    }
  });
});

test("viewed_ads false is not a filter, and a row without ads reads as not viewed (GET-10882)", () => {
  assert.deepEqual(toCompetitorApiV2FilterParams({ viewed_ads: false }), []);
  const row = fromCompetitorApiV2Account({
    ...V2_ACCOUNT,
    account_viewed_ads: false
  });
  assert.equal(row.viewedAds, false);
  assert.equal(row.adsLastShownAt, null);
  assert.equal(row.adImpressions, 0);
});

// GET-10973 — v2 renamed competitor_* to vendor_*. A server without the rename
// sends only the earlier names; every v2 response is read under the current ones.
test("an earlier server's competitor_* fields are read under their vendor_* names", () => {
  const earlier = {
    data: {
      accounts: [
        {
          account_competitors: "HubSpot, G2",
          account_competitor_cycle_stage: "Late Stage",
          account_competitor_cycle_reason: "Pricing review",
          account_confirmed_competitor: "HubSpot - Source: https://x",
          job_postings: { competitors_mentioned: ["HubSpot"] },
          contacts: [
            { signals: [{ competitor_name: "HubSpot", competitor_rep_title: "AE" }] }
          ]
        }
      ],
      keys: [{ key: "contacts.signals.competitor_name", values: ["HubSpot"] }]
    }
  };
  const read = withVendorFieldNames(earlier).data;
  const [account] = read.accounts;
  assert.equal(account.account_vendors, "HubSpot, G2");
  assert.equal(account.account_vendor_cycle_stage, "Late Stage");
  assert.equal(account.account_vendor_cycle_reason, "Pricing review");
  assert.equal(account.account_confirmed_vendor, "HubSpot - Source: https://x");
  assert.deepEqual(account.job_postings.vendors_mentioned, ["HubSpot"]);
  assert.equal(account.contacts[0].signals[0].vendor_name, "HubSpot");
  assert.equal(account.contacts[0].signals[0].vendor_rep_title, "AE");
  assert.equal(read.keys[0].key, "contacts.signals.vendor_name");
  // A current server's value is never overwritten by the earlier name.
  assert.equal(
    withVendorFieldNames({ account_vendors: "A", account_competitors: "B" })
      .account_vendors,
    "A"
  );
  assert.deepEqual(fromCompetitorApiV2Account(account).competitors, ["HubSpot", "G2"]);
});

test("LetterboxClient applies the vendor names to v2 responses only", async () => {
  const client = new LetterboxClient({
    apiUrl: "http://letterbox.test",
    accessToken: "token"
  });
  client.client.defaults.adapter = async (config) => ({
    data: { account_competitors: "HubSpot" },
    status: 200,
    statusText: "OK",
    headers: {},
    config
  });
  const v2 = await client.client.get("/api/v2/accounts");
  assert.equal(v2.data.account_vendors, "HubSpot");
  const v1 = await client.client.get("/api/v1/tracked-competitors");
  assert.equal(v1.data.account_vendors, undefined);
});
