import assert from "node:assert/strict";
import test from "node:test";

import { AxiosError } from "axios";

import { LetterboxClient } from "../dist/client/letterbox-client.js";
import {
  prioritizeAccounts,
  shortTitle,
  uniqueNames,
  toChangeItems,
  toPreviousPeriod,
  toRoiReport,
  toBriefAdEvents,
  toBriefTimeline,
  todayIso,
  toV2FilterPairs,
  toWhatTheyDid,
  toWhyNow,
  toWorkStatus,
  V2_FILTER_JSON_SCHEMA,
  V2_OUTREACH_ATTRIBUTIONS,
  V2_STAGES
} from "../dist/client/competitor-v2-tasks.js";
import {
  handlePrioritizeAccounts,
  toCandidateQueries
} from "../dist/tools/competitor-prioritize-accounts.js";
import { handleFindAccounts } from "../dist/tools/competitor-find-accounts.js";
import {
  handleGetAccountBrief,
  toSuggestionSearchTerm
} from "../dist/tools/competitor-get-account-brief.js";
import { handleWhatsChanged } from "../dist/tools/competitor-whats-changed.js";
import {
  GetRoiReportSchema,
  handleGetRoiReport
} from "../dist/tools/competitor-get-roi-report.js";
import { handleExportAudience } from "../dist/tools/competitor-export-audience.js";
import { handleUpdateAccount } from "../dist/tools/competitor-update-account.js";
import {
  readOnlyToolNames,
  tools,
  toolHandlers,
  toolSchemas
} from "../dist/tools/index.js";

// The task-oriented competitor tools. They read the published v2
// API by its own field names and do the ranking, exclusions and period
// scoping here, so the agent gets a short answer it can repeat.

const NOW = Date.parse("2026-11-25T12:00:00.000Z");
const daysBefore = (days) =>
  new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
// For handlers that read the real clock (find_accounts uses Date.now()).
const daysBeforeToday = (days) =>
  new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);

// Answers every request in-process through an axios adapter, so the real
// client (envelope handling, errors, the /api/v2 prefix) is under test too.
// `respond` returns the body, or { __status, ...body } for an error.
function clientWith(respond) {
  const calls = [];
  const adapter = async (config) => {
    const method = String(config.method || "get").toUpperCase();
    const body =
      typeof config.data === "string" && config.data
        ? JSON.parse(config.data)
        : config.data;
    calls.push({ method, url: config.url, ...(body ? { body } : {}) });
    const answer = await respond(method, config.url, body);
    const status = answer?.__status || 200;
    const response = {
      data: answer,
      status,
      statusText: String(status),
      headers: answer?.__headers || {},
      config,
      request: {}
    };
    if (status >= 400) {
      throw new AxiosError(
        `Request failed with status code ${status}`,
        AxiosError.ERR_BAD_REQUEST,
        config,
        {},
        response
      );
    }
    return response;
  };
  const client = new LetterboxClient({
    apiUrl: "http://letterbox.test",
    accessToken: "token",
    adapter
  });
  return { client, calls };
}

const queryOf = (url) => new URLSearchParams(url.split("?")[1] || "");
const pathOf = (url) => url.split("?")[0];

const signalContact = (name, title, extra = {}) => ({
  contact_name: name,
  contact_job_title: title,
  // The profile link's key names its network; the server reads it by shape.
  contact_network_url: `https://example.com/in/${name.toLowerCase()}`,
  contact_type: "Signal Contact",
  contact_fit: "Strong fit",
  contact_latest_signal_date: daysBefore(3),
  recommended_channels: "Email + Call",
  contact_work_email: `${name.toLowerCase()}@acme.com`,
  signals: [
    {
      signal_type: "Comment",
      signal_summary:
        "Commented on a HubSpot rep's post about pipeline reviews",
      signal_date: daysBefore(3),
      vendor_name: "HubSpot"
    }
  ],
  ...extra
});

const account = (id, extra = {}) => ({
  account_id: `domain:${id}.com`,
  company_name: id,
  company_domain: `${id}.com`,
  company_size: "1001-5000",
  account_priority: "High",
  account_vendor_cycle_stage: "Early Stage",
  account_vendors: "HubSpot",
  account_icp_fit: true,
  account_signal_is_historic: false,
  account_contact_count: 2,
  latest_signal_date: daysBefore(3),
  crm_is_customer: false,
  crm_has_open_opp: false,
  outreach_started: false,
  outreach_last_date: "",
  contacts: [
    signalContact("Jane", "VP Marketing"),
    signalContact("Raj", "RevOps Lead")
  ],
  buying_committee: [
    {
      contact_name: "Cy",
      contact_job_title: "CFO",
      contact_type: "Buying Committee",
      recommended_channels: "Email"
    }
  ],
  ...extra
});

const CANDIDATES = [
  account("acme"),
  account("older", {
    latest_signal_date: daysBefore(40),
    account_priority: "Medium"
  }),
  account("customer", { crm_is_customer: true }),
  account("historic", {
    account_signal_is_historic: true,
    latest_signal_date: ""
  }),
  account("openopp", { crm_has_open_opp: true }),
  account("touched", {
    outreach_last_date: daysBefore(5),
    outreach_started: true
  }),
  account("lost", {
    crm_latest_opp_stage: "Closed Lost",
    crm_latest_opp_close_date: daysBefore(20)
  }),
  account("dismissed", { account_dismissed_date: daysBefore(1) }),
  account("claimed", { account_claimed_by_email: "someone@us.com" })
];

test("filters go out by their v2 names, a list repeating its parameter", () => {
  assert.deepEqual(
    toV2FilterPairs({
      account_priority: ["High", "Medium"],
      account_icp_fit: true,
      crm_custom_fields: { "hubspot:company:tier": ["A", "B"] },
      filter: {
        latest_signal_date: { gte: "2026-11-01" },
        company_hq_country: "US"
      }
    }),
    [
      ["account_priority", "High"],
      ["account_priority", "Medium"],
      ["account_icp_fit", "true"],
      ["crm_custom_fields[hubspot:company:tier]", "A"],
      ["crm_custom_fields[hubspot:company:tier]", "B"],
      ["filter[latest_signal_date][gte]", "2026-11-01"],
      ["filter[company_hq_country]", "US"]
    ]
  );
});

test("one-directional booleans go out as the row filter that means the same thing", () => {
  assert.deepEqual(toV2FilterPairs({ account_viewed_ads: false }), [
    ["filter[account_viewed_ads]", "false"]
  ]);
  assert.deepEqual(toV2FilterPairs({ account_viewed_ads: true }), [
    ["account_viewed_ads", "true"]
  ]);
  assert.deepEqual(toV2FilterPairs({ crm_has_opp: true }), [
    ["filter[crm_latest_opp_stage][exists]", "true"]
  ]);
  assert.deepEqual(toV2FilterPairs({ crm_has_opp: false }), [
    ["crm_has_opp", "false"]
  ]);
});

test("contact email and phone keys cannot be filtered on, with any operator", () => {
  for (const key of [
    "contacts.contact_work_email",
    "contact_work_email",
    "contacts.contact_phone_number",
    "contact_phone_number"
  ]) {
    for (const condition of [
      "jane@gmail.com",
      { contains: "@gmail.com" },
      { exists: true }
    ]) {
      assert.throws(
        () => toV2FilterPairs({ filter: { [key]: condition } }),
        /cannot be filtered on/,
        key
      );
    }
  }
  assert.deepEqual(
    toV2FilterPairs({
      filter: { "contacts.contact_name": { contains: "Ann" } }
    }),
    [["filter[contacts.contact_name][contains]", "Ann"]]
  );
});

test("prioritize ranks by priority tier and keeps the API's order within a tier; triggers never move an account", () => {
  // A Low account with a signal today and several triggers would outscore a
  // High one with an old signal under any freshness or trigger weighting.
  const lowAndFresh = account("lowfresh", {
    account_priority: "Low",
    latest_signal_date: daysBefore(0),
    account_optimal_outreach_date: daysBefore(0),
    account_confirmed_vendor: "HubSpot"
  });
  const highAndOld = account("highold", {
    latest_signal_date: daysBefore(45),
    account_contact_count: 1,
    contacts: [signalContact("Jane", "VP Marketing")]
  });
  const mediumFirst = account("mediumfirst", { account_priority: "Medium" });
  const highSecond = account("highsecond", {
    latest_signal_date: daysBefore(1)
  });
  const result = prioritizeAccounts(
    [lowAndFresh, mediumFirst, highAndOld, highSecond],
    { goal: "outreach", limit: 10, nowMs: NOW }
  );
  assert.deepEqual(
    result.accounts.map((row) => row.account_id),
    [
      // High, in the order the API returned them, even though the second has
      // the fresher signal.
      "domain:highold.com",
      "domain:highsecond.com",
      "domain:mediumfirst.com",
      "domain:lowfresh.com"
    ]
  );
  const lowRow = result.accounts[3];
  assert.ok(lowRow.triggers.includes("new_signal_7d"));
  assert.ok(lowRow.triggers.includes("optimal_outreach_window"));
  assert.match(lowRow.why_now, /optimal outreach date/);
});

test("prioritize ranks only workable accounts, says why, and counts the rest", () => {
  const result = prioritizeAccounts(CANDIDATES, {
    goal: "outreach",
    limit: 10,
    peoplePerAccount: 3,
    nowMs: NOW
  });

  // Historic-only accounts keep their priority: the High one ranks with the
  // other High account, ahead of Medium.
  assert.deepEqual(
    result.accounts.map((row) => row.account_id),
    ["domain:acme.com", "domain:historic.com", "domain:older.com"]
  );
  assert.deepEqual(result.excluded_counts, {
    customer: 1,
    being_worked: 2,
    recently_lost: 1,
    dismissed: 1,
    claimed_by_other: 1
  });
  assert.equal(result.total_candidates, CANDIDATES.length);
  for (const row of result.accounts) {
    assert.ok(row.why_now.length > 0);
    assert.doesNotMatch(row.why_now, /immediately/i);
    assert.equal(row.work_status, "not_worked");
  }
  assert.match(
    result.accounts[1].why_now,
    /existing relationship with HubSpot \(no dated signal\)/
  );
  const [top] = result.accounts;
  assert.deepEqual(top.triggers, ["new_signal_7d", "multi_contact"]);
  assert.match(
    top.why_now,
    /^VP Marketing and RevOps Lead showed signals toward HubSpot, the latest 3 days ago\./
  );
  assert.match(top.why_now, /Not contacted yet\./);
  // Contacts with signals first, then the committee, which did nothing.
  assert.deepEqual(
    top.people.map((person) => [
      person.contact_type,
      person.what_they_did !== ""
    ]),
    [
      ["Signal Contact", true],
      ["Signal Contact", true],
      ["Buying Committee", false]
    ]
  );
  assert.ok(top.people.every((person) => person.recommendedAction));
  assert.equal(result.recommendations_present, true);
});

test("prioritize says when no returned person has a recommendation", () => {
  const blank = (row) => ({
    ...row,
    contacts: row.contacts.map((contact) => ({
      ...contact,
      recommended_channels: ""
    })),
    buying_committee: []
  });
  const result = prioritizeAccounts([blank(account("acme"))], {
    goal: "outreach",
    limit: 5,
    nowMs: NOW
  });
  assert.equal(result.recommendations_present, false);
  assert.equal(result.capacity_plan_configured, undefined);
  assert.equal(result.accounts[0].people[0].recommendedAction, "");
});

test("prioritize narrows to a rep's book, a change window, and advertising drops people", () => {
  const book = prioritizeAccounts(
    [
      account("mine", { crm_account_owner_email: "ryan@us.com" }),
      account("theirs", { crm_account_owner_email: "alex@us.com" }),
      account("unowned", { crm_account_owner_email: "" })
    ],
    {
      goal: "outreach",
      limit: 5,
      ownerEmail: "Ryan@us.com",
      includeUnowned: true,
      nowMs: NOW
    }
  );
  assert.deepEqual(book.accounts.map((row) => row.company_name).sort(), [
    "mine",
    "unowned"
  ]);
  assert.equal(book.excluded_counts.owned_by_other, 1);

  const since = prioritizeAccounts(CANDIDATES.slice(0, 2), {
    goal: "outreach",
    limit: 5,
    since: daysBefore(7),
    nowMs: NOW
  });
  assert.deepEqual(
    since.accounts.map((row) => row.company_name),
    ["acme"]
  );
  assert.equal(since.excluded_counts.no_change_since, 1);

  const ads = prioritizeAccounts(CANDIDATES, {
    goal: "advertising",
    limit: 20,
    nowMs: NOW
  });
  assert.ok(ads.accounts.some((row) => row.company_name === "openopp"));
  assert.ok(ads.accounts.every((row) => row.people === undefined));
  assert.equal(ads.recommendations_present, undefined);
});

test("prioritize_accounts reads one candidate query, never asks about stale, and stays compact", async () => {
  const many = Array.from({ length: 30 }, (_, index) =>
    account(`company${index}`, {
      company_name: `Company Number ${index} Incorporated`,
      account_confirmed_vendor: "HubSpot - Source: https://example.com/jobs/1",
      account_estimated_renewal_date: daysBefore(-60)
    })
  );
  const { client, calls } = clientWith(() => ({
    data: { accounts: many },
    pagination: { has_more: false },
    meta: { data_as_of: "2026-11-25T11:00:00Z" }
  }));

  const output = await handlePrioritizeAccounts(client, { limit: 10 });
  const result = JSON.parse(output);

  // Stale is internal-only: one read, no freshness filter.
  assert.equal(calls.length, 1);
  const candidateQuery = queryOf(calls[0].url);
  assert.equal(candidateQuery.has("account_signal_freshness"), false);
  assert.deepEqual(candidateQuery.getAll("account_priority"), [
    "High",
    "Medium",
    "Low"
  ]);
  assert.equal(
    candidateQuery.get("include"),
    "contacts,buying_committee,contact_info"
  );
  assert.equal(candidateQuery.get("max_contacts_per_account"), "3");
  // Customers are left out by the API, before the cap; historic-only
  // accounts are read, since they keep their priority.
  assert.equal(candidateQuery.get("crm_is_customer"), "false");
  assert.equal(candidateQuery.has("filter[account_signal_is_historic]"), false);
  assert.equal(result.candidates_capped, false);
  assert.equal(result.notes, undefined);
  assert.equal(result.accounts.length, 10);
  assert.equal(result.excluded_counts.stale, undefined);
  assert.match(
    result.accounts[0].why_now,
    /Job postings confirm they use HubSpot\./
  );
  assert.equal(result.data_as_of, "2026-11-25T11:00:00Z");
  // Acceptance: ten ranked accounts fit in about 3k tokens.
  assert.ok(
    output.length / 4 < 3000,
    `~${Math.round(output.length / 4)} tokens`
  );
});

test("filters offer only the stages and attribution values the API accepts", () => {
  assert.ok(!V2_STAGES.includes("Competitor Customer"));
  assert.ok(V2_OUTREACH_ATTRIBUTIONS.includes("not_attributed"));
  assert.ok(!V2_OUTREACH_ATTRIBUTIONS.includes("pending_analysis"));
  assert.doesNotMatch(
    V2_FILTER_JSON_SCHEMA.outreach_attribution.description,
    /pending_analysis/
  );
});

test("prioritize_accounts with a priority asks for only that priority", async () => {
  const { client, calls } = clientWith(() => ({
    data: { accounts: [account("acme")] },
    pagination: { has_more: true, total: 900 },
    meta: {}
  }));
  const result = JSON.parse(
    await handlePrioritizeAccounts(client, { account_priority: "High" })
  );
  assert.deepEqual(queryOf(calls[0].url).getAll("account_priority"), ["High"]);
  assert.equal(result.candidates_capped, true);
  assert.match(result.notes[0], /excluded_counts cover only the accounts read/);
});

test("prioritize_accounts reads a rep's owned, claimed and (optionally) unowned accounts, and each kind of change", () => {
  const queries = toCandidateQueries(
    { owner_email: "ryan@us.com", include_unowned: true, since: "2026-11-24" },
    "outreach",
    NOW
  ).map((pairs) => new URLSearchParams(pairs));
  // 3 ownership branches x 3 change branches.
  assert.equal(queries.length, 9);
  assert.equal(
    queries.filter(
      (query) => query.get("crm_account_owner_email") === "ryan@us.com"
    ).length,
    3
  );
  assert.equal(
    queries.filter(
      (query) =>
        query.get("filter[account_claimed_by_email][contains]") ===
        "ryan@us.com"
    ).length,
    3
  );
  assert.equal(
    queries.filter(
      (query) =>
        query.get("filter[crm_account_owner_email][exists]") === "false"
    ).length,
    3
  );
  assert.equal(
    queries.filter(
      (query) => query.get("filter[latest_signal_date][gte]") === "2026-11-24"
    ).length,
    3
  );
  assert.equal(
    queries.filter(
      (query) => query.get("filter[account_found_date][gte]") === "2026-11-24"
    ).length,
    3
  );
  assert.ok(
    queries.some(
      (query) =>
        query.get("filter[account_optimal_outreach_date][lte]") === "2026-12-02"
    )
  );

  // A caller's own customer or historic filter is left alone.
  const [own] = toCandidateQueries(
    { crm_is_customer: true, filter: { account_signal_is_historic: true } },
    "outreach",
    NOW
  ).map((pairs) => new URLSearchParams(pairs));
  assert.deepEqual(own.getAll("crm_is_customer"), ["true"]);
  assert.deepEqual(own.getAll("filter[account_signal_is_historic]"), ["true"]);
});

test("prioritize_accounts merges a claimed account into the rep's list", async () => {
  const { client } = clientWith((method, url) => {
    const query = queryOf(url);
    const rows = query.has("filter[account_claimed_by_email][contains]")
      ? [
          account("claimedbyme", {
            crm_account_owner_email: "alex@us.com",
            account_claimed_by_email: "ryan@us.com"
          })
        ]
      : [account("mine", { crm_account_owner_email: "ryan@us.com" })];
    return {
      data: { accounts: rows },
      pagination: { has_more: false },
      meta: {}
    };
  });
  const result = JSON.parse(
    await handlePrioritizeAccounts(client, { owner_email: "ryan@us.com" })
  );
  assert.deepEqual(result.accounts.map((row) => row.company_name).sort(), [
    "claimedbyme",
    "mine"
  ]);
});

test("why_now uses the caller's being_worked_days", () => {
  const touched = account("touched", { outreach_last_date: daysBefore(10) });
  assert.match(toWhyNow(touched, [], NOW, 3), /Last outreach was /);
  assert.doesNotMatch(toWhyNow(touched, [], NOW), /Last outreach was /);
});

test("find_accounts is compact by default and adds work_status", async () => {
  const { client, calls } = clientWith(() => ({
    data: {
      accounts: [
        account("acme", {
          contacts: undefined,
          buying_committee: undefined,
          outreach_last_date: daysBeforeToday(2)
        })
      ]
    },
    pagination: { has_more: true, next_cursor: "abc" },
    meta: {}
  }));
  const result = JSON.parse(
    await handleFindAccounts(client, {
      account_priority: "High",
      fields: ["company_name"]
    })
  );
  const query = queryOf(calls[0].url);
  assert.equal(pathOf(calls[0].url), "/api/v2/accounts");
  assert.equal(query.get("account_priority"), "High");
  // contacts with 0 per account: no people, but account_contact_count.
  assert.equal(query.get("include"), "contacts");
  assert.equal(query.get("max_contacts_per_account"), "0");
  assert.match(query.get("fields"), /^company_name,crm_is_customer,/);
  assert.equal(result.accounts[0].work_status, "in_outreach");
  // Fields read only to work out the status are not returned.
  assert.equal(result.accounts[0].outreach_last_date, undefined);
  assert.equal(result.pagination.next_cursor, "abc");
});

test("find_accounts asks for the lists it includes, never sends work_status, and keeps the cursor's page size", async () => {
  const { client, calls } = clientWith(() => ({
    data: { accounts: [account("acme")] },
    pagination: { has_more: false },
    meta: {}
  }));
  const result = JSON.parse(
    await handleFindAccounts(client, {
      fields: ["company_name", "work_status"],
      include: ["buying_committee", "job_postings"]
    })
  );
  const fields = queryOf(calls[0].url).get("fields").split(",");
  assert.ok(fields.includes("buying_committee"));
  assert.ok(fields.includes("job_postings"));
  assert.ok(!fields.includes("contacts"));
  assert.ok(!fields.includes("work_status"));
  assert.equal(result.accounts[0].work_status, "not_worked");

  // Default rows drop the fields read only for work_status.
  const defaults = JSON.parse(await handleFindAccounts(client, {}));
  assert.equal(defaults.accounts[0].crm_is_customer, undefined);
  assert.equal(defaults.accounts[0].account_contact_count, 2);

  await handleFindAccounts(client, { cursor: "abc" });
  assert.equal(queryOf(calls[calls.length - 1].url).has("page_size"), false);
  await handleFindAccounts(client, { cursor: "abc", page_size: 50 });
  assert.equal(queryOf(calls[calls.length - 1].url).get("page_size"), "50");
});

test("get_account_brief returns suggestions for an unknown company", async () => {
  const { client } = clientWith((method, url) =>
    pathOf(url) === "/api/v2/accounts/lookup"
      ? {
          __status: 404,
          error: { code: "account_not_found", message: "no" }
        }
      : {
          data: {
            accounts: [
              {
                account_id: "domain:vanta.com",
                company_name: "Vanta",
                company_domain: "vanta.com"
              }
            ]
          }
        }
  );
  const result = JSON.parse(
    await handleGetAccountBrief(client, { name: "Vantaa" })
  );
  assert.equal(result.found, false);
  assert.deepEqual(result.suggestions, [
    {
      account_id: "domain:vanta.com",
      company_name: "Vanta",
      company_domain: "vanta.com"
    }
  ]);
});

test("a missed lookup searches for the company part of the id, domain or name", () => {
  assert.equal(toSuggestionSearchTerm("domain:acme.com"), "acme");
  assert.equal(toSuggestionSearchTerm("https://app.acme.com/x"), "acme");
  assert.equal(toSuggestionSearchTerm("acme.co.uk"), "acme");
  assert.equal(toSuggestionSearchTerm("name:acme inc"), "acme inc");
  assert.equal(
    toSuggestionSearchTerm("St. Luke's Health"),
    "St. Luke's Health"
  );
});

test("get_account_brief keeps the contact count without people and dates each person's last touch", async () => {
  const { client, calls } = clientWith((method, url) => {
    if (pathOf(url).endsWith("/outreach")) {
      return {
        data: {
          contact_activity: [
            {
              contact_name: "Jane",
              outreach_last_outbound_at: "2026-11-10T10:00:00Z",
              outreach_last_reply_at: "2026-11-12T10:00:00Z"
            }
          ]
        }
      };
    }
    if (pathOf(url).endsWith("/buying-committee")) {
      return { data: { buying_committee: [] } };
    }
    return { data: { account: account("acme") }, meta: {} };
  });
  await handleGetAccountBrief(client, {
    account_id: "domain:acme.com",
    sections: ["summary"]
  });
  const summaryQuery = queryOf(calls[0].url);
  assert.equal(summaryQuery.get("include"), "contacts");
  assert.equal(summaryQuery.get("max_contacts_per_account"), "0");

  calls.length = 0;
  const brief = JSON.parse(
    await handleGetAccountBrief(client, {
      account_id: "domain:acme.com",
      sections: ["people"]
    })
  );
  assert.ok(calls.some((call) => pathOf(call.url).endsWith("/outreach")));
  const jane = brief.people.find((person) => person.contact_name === "Jane");
  const raj = brief.people.find((person) => person.contact_name === "Raj");
  assert.equal(jane.last_touch_date, "2026-11-12");
  assert.equal(raj.last_touch_date, "");
});

test("the brief merges signals, outreach and opportunities into one dated timeline", () => {
  const { timeline, pre_existing_relationships } = toBriefTimeline({
    account: {
      contacts: [
        signalContact("Jane", "VP Marketing"),
        {
          contact_name: "Old",
          signals: [{ signal_is_historic: true, vendor_name: "Zoom" }]
        }
      ]
    },
    outreach: {
      // Pre-rename labels (GET-10991) come out in the current vocabulary.
      outreach_attribution: "direct_reply",
      activities: [
        {
          activity_type: "email",
          activity_at: `${daysBefore(2)}T10:00:00Z`,
          direction: "outbound",
          owner_name: "Ryan",
          subject: "Hi",
          outreach_attribution: "direct_reply"
        },
        {
          activity_type: "email",
          activity_at: `${daysBefore(1)}T10:00:00Z`,
          direction: "inbound",
          contact_name: "Jane"
        }
      ],
      outreach_timeline: { meeting_booked_date: daysBefore(0) }
    },
    opportunities: [
      {
        crm_opp_name: "Acme New",
        crm_opp_amount: 24000,
        crm_opp_stage: "Closed Lost",
        crm_opp_created_date: daysBefore(0),
        crm_opp_is_closed: true,
        crm_opp_close_date: daysBefore(0)
      }
    ]
  });
  assert.deepEqual(
    timeline.map((item) => item.type),
    [
      "signal",
      "outreach",
      "reply",
      "meeting",
      "opportunity_created",
      "closed_lost"
    ]
  );
  assert.equal(timeline[3].attribution, "sourced_direct");
  // Every item has an attribution key, blank where there is none.
  assert.ok(timeline.every((item) => typeof item.attribution === "string"));
  assert.equal(timeline[0].attribution, "");
  assert.equal(timeline[1].attribution, "sourced_direct");
  assert.deepEqual(pre_existing_relationships, [
    { actor: "Old", actor_title: "", vendor_name: "Zoom" }
  ]);
});

test("whats_changed counts every match, narrows each group on the server and dates replies by the reply", async () => {
  const rows = (field) =>
    Array.from({ length: 30 }, (_, index) => ({
      account_id: `domain:a${index}.com`,
      company_name: `a${index}`,
      [field]: daysBefore(2),
      account_found_date: daysBefore(100),
      outreach_any_replied: index % 2 === 0,
      crm_latest_opp_stage: index % 3 === 0 ? "Closed Won" : "Closed Lost"
    }));
  const { client, calls } = clientWith((method, url) => {
    const query = queryOf(url);
    if (pathOf(url) === "/api/v2/analytics/outreach") {
      return { data: { replied_count: 14 } };
    }
    if (pathOf(url).endsWith("/outreach")) {
      // a0 replied inside the window; every other account replied long ago.
      const replyDate = pathOf(url).includes("a0.com")
        ? daysBefore(2)
        : daysBefore(200);
      return {
        data: {
          contact_activity: [
            {
              outreach_last_reply_at: `${replyDate}T09:00:00Z`,
              outreach_reply_classification: "positive"
            }
          ]
        }
      };
    }
    const field =
      [...query.keys()].find((key) => key.endsWith("[gte]"))?.slice(7, -6) ||
      "outreach_last_date";
    const stage = query.get("filter[crm_latest_opp_stage][contains]");
    const matching = rows(field).filter(
      (row) =>
        (!stage || row.crm_latest_opp_stage.toLowerCase().includes(stage)) &&
        (!query.has("filter[outreach_any_replied]") || row.outreach_any_replied)
    );
    return {
      data: { accounts: matching },
      pagination: { has_more: false, total: matching.length + 100 },
      meta: {}
    };
  });
  const result = JSON.parse(
    await handleWhatsChanged(client, {
      since: daysBefore(7),
      owner_email: "ryan@us.com"
    })
  );
  const listCalls = calls.filter(
    (call) => pathOf(call.url) === "/api/v2/accounts"
  );
  assert.equal(listCalls.length, 8);
  assert.ok(
    listCalls.every(
      (call) =>
        queryOf(call.url).get("crm_account_owner_email") === "ryan@us.com"
    )
  );
  // The count is the API's total, not the rows read.
  assert.equal(result.new_signals.count, 130);
  assert.equal(result.new_signals.items.length, 25);
  assert.equal(result.new_signals.more, true);
  assert.equal(result.closed_won.count, 110);
  assert.equal(result.closed_lost.count, 120);
  assert.ok(
    result.closed_lost.items.every((item) => /Closed Lost/.test(item.summary))
  );
  // The replies read is not windowed on outreach_last_date (outbound only).
  const repliesRead = listCalls.find((call) =>
    queryOf(call.url).has("filter[outreach_any_replied]")
  );
  assert.ok(
    ![...queryOf(repliesRead.url).keys()].some((key) =>
      key.startsWith("filter[outreach_last_date]")
    )
  );
  // The count is every account that replied in the window, from
  // /analytics/outreach with the same filters; the items are the checked
  // accounts whose reply falls in the window (only a0).
  const analyticsCall = calls.find(
    (call) => pathOf(call.url) === "/api/v2/analytics/outreach"
  );
  const analyticsQuery = queryOf(analyticsCall.url);
  assert.equal(analyticsQuery.get("start_date"), daysBefore(7));
  assert.equal(analyticsQuery.get("end_date"), todayIso());
  assert.equal(analyticsQuery.get("crm_account_owner_email"), "ryan@us.com");
  assert.equal(analyticsQuery.get("fields"), "replied_count");
  assert.ok(
    ![...analyticsQuery.keys()].some((key) => key.startsWith("filter["))
  );
  assert.equal(result.replies.count, 14);
  assert.equal(result.replies.count_is_lower_bound, undefined);
  assert.equal(result.replies.more, true);
  assert.equal(result.replies.items.length, 1);
  assert.ok(!result.notes.some((note) => /lower bound/.test(note)));
  assert.deepEqual(result.replies.items[0], {
    account_id: "domain:a0.com",
    company_name: "a0",
    date: daysBefore(2),
    summary: "Replied to outreach (positive).",
    outreach_reply_classification: "positive"
  });
  assert.doesNotMatch(JSON.stringify(result), /stale/i);
});

test("whats_changed keeps every group when a reply check fails on the rate limit, and falls back to a lower bound without the replies count", async () => {
  const { client } = clientWith((method, url) => {
    if (pathOf(url) === "/api/v2/analytics/outreach") {
      throw new Error("429 rate limited");
    }
    if (pathOf(url).endsWith("/outreach")) {
      if (!pathOf(url).includes("a0.com")) throw new Error("429 rate limited");
      return {
        data: {
          contact_activity: [
            {
              outreach_last_reply_at: `${daysBefore(2)}T09:00:00Z`,
              outreach_reply_classification: "positive"
            }
          ]
        }
      };
    }
    const field =
      [...queryOf(url).keys()]
        .find((key) => key.endsWith("[gte]"))
        ?.slice(7, -6) || "outreach_last_date";
    const matching = Array.from({ length: 8 }, (_, index) => ({
      account_id: `domain:a${index}.com`,
      company_name: `a${index}`,
      [field]: daysBefore(2),
      account_found_date: daysBefore(100),
      outreach_any_replied: true
    }));
    return {
      data: { accounts: matching },
      pagination: { has_more: false, total: matching.length },
      meta: {}
    };
  });
  const result = JSON.parse(
    await handleWhatsChanged(client, { since: daysBefore(7) })
  );
  assert.equal(result.new_signals.count, 8);
  assert.equal(result.replies.count, 1);
  assert.equal(result.replies.count_is_lower_bound, true);
  assert.equal(result.replies.more, true);
  assert.ok(result.notes.some((note) => /replies .* lower bound/.test(note)));
});

test("change items keep only the window and the matching outcome", () => {
  const items = toChangeItems(
    "closed_won",
    [
      {
        account_id: "a",
        crm_latest_opp_close_date: "2026-11-20",
        crm_latest_opp_stage: "Closed Won",
        crm_latest_opp_amount: 24000,
        outreach_attribution: "sourced_direct"
      },
      {
        account_id: "b",
        crm_latest_opp_close_date: "2026-10-01",
        crm_latest_opp_stage: "Closed Won"
      },
      {
        account_id: "c",
        crm_latest_opp_close_date: "2026-11-21",
        crm_latest_opp_stage: "Closed Lost"
      }
    ],
    "2026-11-01",
    "2026-11-25"
  );
  assert.deepEqual(
    items.map((item) => item.account_id),
    ["a"]
  );
  assert.equal(
    items[0].summary,
    "Closed Won (24000); attribution sourced_direct."
  );
});

test("the ROI report keeps sourced and influenced apart and says when samples are thin", () => {
  const report = toRoiReport({
    period: { start_date: "2026-08-01", end_date: "2026-10-31" },
    metrics: {
      "deals-and-meetings": {
        meetings_after_signal_count: 7,
        deals_after_signal_count: 7,
        deals_after_signal_pipeline: 575000,
        deals_after_signal_account_count: 6,
        attribution_label_counts: {
          meetings: {
            sourced_direct: 2,
            sourced_inbound: 1,
            influenced: 1,
            spotted_early: 2,
            heads_up: 1,
            pending_analysis: 0
          }
        }
      },
      "pipeline-coverage": {
        total_open_opportunities: 56,
        opportunity_count: 9,
        opportunity_percent: 16.1
      },
      "priority-breakdown": { total_companies: 541, high_priority_count: 40 },
      outreach: {
        outreached_after_signal_count: 3,
        replied_after_signal_count: 3
      },
      "win-rate": {
        win_rate_with_signal: 0,
        win_rate_without_signal: 9.1,
        closed_won_with_signal_count: 0,
        closed_lost_with_signal_count: 16,
        closed_won_without_signal_count: 9,
        closed_lost_without_signal_count: 90
      }
    },
    dealAccounts: [
      {
        account_id: "a",
        outreach_attribution: "sourced_direct",
        crm_latest_opp_amount: 24000,
        crm_latest_opp_created_date: "2026-09-01",
        crm_latest_opp_stage: "Closed Won",
        crm_latest_opp_close_date: "2026-10-20"
      },
      {
        account_id: "b",
        outreach_attribution: "sourced_inbound",
        crm_latest_opp_amount: 24000,
        crm_latest_opp_created_date: "2026-10-01",
        crm_latest_opp_stage: "Discovery"
      },
      {
        account_id: "c",
        outreach_attribution: "influenced",
        crm_latest_opp_amount: 24000,
        crm_latest_opp_created_date: "2026-10-02",
        crm_latest_opp_stage: "Discovery"
      },
      {
        account_id: "d",
        outreach_attribution: "sourced_direct",
        crm_latest_opp_amount: 99000,
        crm_latest_opp_created_date: "2026-07-01",
        crm_latest_opp_stage: "Discovery"
      }
    ]
  });
  assert.deepEqual(report.sourced, {
    meetings: 3,
    opportunities: 2,
    pipeline: 48000,
    closed_won: 1,
    closed_won_amount: 24000,
    definition: "outreach_attribution sourced_direct + sourced_inbound only"
  });
  assert.equal(report.influenced.meetings, 1);
  assert.equal(report.influenced.pipeline, 24000);
  assert.equal(report.spotted_early.meetings, 2);
  assert.equal(report.heads_up.meetings, 1);
  assert.equal(report.detected, undefined);
  assert.equal(report.competitive_deals, undefined);
  // Unattributed deals after a signal are reported, never folded into sourced.
  assert.equal(report.after_signal.opportunities, 7);
  assert.equal(report.after_signal.pipeline, 575000);
  assert.equal(report.win_rate.sample_size_ok, false);
  assert.match(report.caveats[0], /based on 16 closed deals/);
  assert.equal(report.pipeline_coverage.reliable, true);
  assert.deepEqual(
    report.deals.map((deal) => deal.account_id),
    ["a", "b", "c"]
  );
});

test("the ROI report reads pre-rename labels as the current ones (GET-10991)", () => {
  const report = toRoiReport({
    period: { start_date: "2026-10-01", end_date: "2026-10-31" },
    metrics: {
      "deals-and-meetings": {
        attribution_label_counts: {
          // A record the migration has not rewritten yet, next to a new one.
          meetings: {
            direct_reply: 1,
            sourced_direct: 1,
            driven: 1,
            assisted: 2,
            detected: 3,
            competitive_deal: 4
          }
        }
      }
    },
    dealAccounts: [
      {
        account_id: "legacy",
        outreach_attribution: "driven",
        crm_latest_opp_amount: 5000,
        crm_latest_opp_created_date: "2026-10-03",
        crm_latest_opp_stage: "Discovery"
      }
    ]
  });
  assert.equal(report.sourced.meetings, 3);
  assert.equal(report.sourced.opportunities, 1);
  assert.equal(report.sourced.pipeline, 5000);
  assert.equal(report.influenced.meetings, 2);
  assert.equal(report.spotted_early.meetings, 3);
  assert.equal(report.heads_up.meetings, 4);
  assert.equal(report.deals[0].outreach_attribution, "sourced_inbound");
});

test("the ROI report counts an account read by both deal queries once", () => {
  const wonInPeriod = {
    account_id: "a",
    outreach_attribution: "sourced_direct",
    crm_latest_opp_amount: 24000,
    crm_latest_opp_created_date: "2026-10-05",
    crm_latest_opp_stage: "Closed Won",
    crm_latest_opp_close_date: "2026-10-20"
  };
  const report = toRoiReport({
    period: { start_date: "2026-10-01", end_date: "2026-10-31" },
    metrics: {},
    // The created read and the closed read both return it.
    dealAccounts: [wonInPeriod, { ...wonInPeriod }],
    dealReadsCapped: true
  });
  assert.equal(report.sourced.opportunities, 1);
  assert.equal(report.sourced.pipeline, 24000);
  assert.equal(report.sourced.closed_won, 1);
  assert.equal(report.sourced.closed_won_amount, 24000);
  assert.equal(report.deals.length, 1);
  assert.ok(report.caveats.some((caveat) => /lower bounds/.test(caveat)));
});

test("get_roi_report narrows deal reads to the caller's attribution and sends no row filter", async () => {
  const { client, calls } = clientWith((method, url) =>
    pathOf(url).startsWith("/api/v2/analytics/")
      ? { data: { attribution_label_counts: { meetings: {} } } }
      : { data: { accounts: [] }, pagination: { has_more: false } }
  );
  const args = GetRoiReportSchema.parse({
    start_date: "2026-10-01",
    end_date: "2026-10-31",
    // A pre-rename value from the caller is sent in the current vocabulary.
    outreach_attribution: "driven",
    filter: { company_hq_country: "US" }
  });
  await handleGetRoiReport(client, args);
  assert.ok(
    calls.every((call) => !/filter%5Bcompany_hq_country/.test(call.url))
  );
  const dealReads = calls.filter(
    (call) => pathOf(call.url) === "/api/v2/accounts"
  );
  assert.ok(dealReads.length >= 2);
  for (const call of dealReads) {
    assert.deepEqual(queryOf(call.url).getAll("outreach_attribution"), [
      "sourced_inbound"
    ]);
  }

  // A bucket the caller filtered out is not read at all.
  calls.length = 0;
  await handleGetRoiReport(client, {
    start_date: "2026-10-01",
    end_date: "2026-10-31",
    outreach_attribution: "spotted_early"
  });
  assert.equal(
    calls.filter((call) => pathOf(call.url) === "/api/v2/accounts").length,
    0
  );
  assert.equal(GetRoiReportSchema.shape.filter, undefined);
});

test("get_roi_report reads every metric for the period and the previous one", async () => {
  const { client, calls } = clientWith((method, url) =>
    pathOf(url).startsWith("/api/v2/analytics/")
      ? { data: { attribution_label_counts: { meetings: {} } } }
      : { data: { accounts: [] }, pagination: { has_more: false } }
  );
  const result = JSON.parse(
    await handleGetRoiReport(client, {
      start_date: "2026-10-01",
      end_date: "2026-10-31",
      compare_to: "previous_period",
      latest_signal_within_days: 30,
      account_priority: "High"
    })
  );
  const analytics = calls.filter((call) =>
    pathOf(call.url).startsWith("/api/v2/analytics/")
  );
  assert.equal(analytics.length, 12);
  assert.ok(
    analytics.every(
      (call) => queryOf(call.url).get("account_priority") === "High"
    )
  );
  // A rolling window is not a period; analytics refuse it.
  assert.ok(
    analytics.every(
      (call) => !queryOf(call.url).has("latest_signal_within_days")
    )
  );
  assert.deepEqual(result.comparison.previous_period, {
    start_date: "2026-08-31",
    end_date: "2026-09-30"
  });
  assert.deepEqual(toPreviousPeriod("2026-08-01", "2026-10-31"), {
    start_date: "2026-05-01",
    end_date: "2026-07-31"
  });
});

test("get_roi_report turns latest_signal_within_days into a latest_signal_after date", async () => {
  const { client, calls } = clientWith((method, url) =>
    pathOf(url).startsWith("/api/v2/analytics/")
      ? { data: { attribution_label_counts: { meetings: {} } } }
      : { data: { accounts: [] }, pagination: { has_more: false } }
  );
  await handleGetRoiReport(client, {
    start_date: "2026-10-01",
    end_date: "2026-10-31",
    latest_signal_within_days: 30,
    latest_signal_after: "2020-01-01"
  });
  const expectedAfter = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000)
    .toISOString()
    .slice(0, 10);
  assert.ok(calls.length > 0);
  for (const call of calls) {
    const query = queryOf(call.url);
    assert.ok(!query.has("latest_signal_within_days"));
    // The later of the two dates is the narrower filter.
    assert.deepEqual(query.getAll("latest_signal_after"), [expectedAfter]);
  }
});

test("export_audience asks the API for a company file and sends no contact type", async () => {
  const { client, calls } = clientWith(() => ({
    data: {
      format: "domains",
      row_count: 2,
      preview: [{ company_domain: "acme.com" }],
      url: "https://cdn.example.com/x.csv"
    }
  }));
  const result = JSON.parse(
    await handleExportAudience(client, { preset: "sell_now" })
  );
  const query = queryOf(calls[0].url);
  assert.equal(pathOf(calls[0].url), "/api/v2/accounts/export");
  assert.equal(query.get("format"), "domains");
  assert.equal(query.get("contact_type"), null);
  assert.equal(query.get("preset"), "sell_now");
  assert.equal(result.url, "https://cdn.example.com/x.csv");
  assert.equal(result.contact_type, undefined);
});

test("update_account posts the action and reports the new work_status", async () => {
  const { client, calls } = clientWith((method) =>
    method === "POST"
      ? {
          data: {
            account_id: "domain:acme.com",
            account_dismissed_date: "2026-11-25",
            account_dismissed_until: "2027-01-31"
          }
        }
      : { data: { account: { account_id: "domain:acme.com" } } }
  );
  const result = JSON.parse(
    await handleUpdateAccount(client, {
      account_id: "domain:acme.com",
      action: "dismiss",
      until: "2027-01-31",
      note: "Lost"
    })
  );
  assert.equal(calls[0].url, "/api/v2/accounts/domain%3Aacme.com/actions");
  assert.deepEqual(calls[0].body, {
    action: "dismiss",
    note: "Lost",
    until: "2027-01-31"
  });
  assert.equal(result.work_status, "dismissed");
});

test("update_account re-reads the account so work_status is not guessed", async () => {
  const { client, calls } = clientWith((method) =>
    method === "POST"
      ? {
          data: {
            account_id: "domain:acme.com",
            action: "unclaim",
            account_claimed_by_email: ""
          }
        }
      : {
          data: {
            account: {
              account_id: "domain:acme.com",
              crm_is_customer: false,
              crm_has_open_opp: true
            }
          }
        }
  );
  const result = JSON.parse(
    await handleUpdateAccount(client, {
      account_id: "domain:acme.com",
      action: "unclaim"
    })
  );
  assert.equal(pathOf(calls[1].url), "/api/v2/accounts/domain%3Aacme.com");
  assert.equal(result.work_status, "opportunity_open");
});

test("update_account reports the saved action with a null work_status when the re-read fails", async () => {
  const { client, calls } = clientWith((method) => {
    if (method === "GET") throw new Error("503 unavailable");
    return {
      data: {
        account_id: "domain:acme.com",
        action: "claim",
        account_claimed_by_email: "ryan@us.com"
      }
    };
  });
  const result = JSON.parse(
    await handleUpdateAccount(client, {
      account_id: "domain:acme.com",
      action: "claim"
    })
  );
  assert.equal(calls.length, 2);
  assert.equal(result.account_claimed_by_email, "ryan@us.com");
  assert.equal(result.work_status, null);
});

test("work_status reads the most decisive state first", () => {
  assert.equal(
    toWorkStatus({
      account_dismissed_date: "x",
      account_claimed_by_email: "y"
    }),
    "dismissed"
  );
  assert.equal(
    toWorkStatus({ crm_is_customer: true, crm_has_open_opp: true }),
    "customer"
  );
  assert.equal(
    toWorkStatus({ outreach_last_date: daysBefore(30) }, { nowMs: NOW }),
    "contacted"
  );
});

test("the task tools are registered, read-only except update_account, and briefly described", () => {
  const names = [
    "prioritize_accounts",
    "find_accounts",
    "get_account_brief",
    "whats_changed",
    "get_roi_report",
    "export_audience",
    "update_account",
    "describe_fields"
  ];
  for (const name of names) {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.ok(tool, name);
    assert.ok(toolHandlers[name] && toolSchemas[name], name);
    assert.equal(
      tool.annotations.readOnlyHint,
      name !== "update_account",
      name
    );
    const words = tool.description.split(/\s+/).length;
    assert.ok(words <= 160, `${name}: ${words} words`);
  }
  assert.ok(!readOnlyToolNames.has("update_account"));
});

test("why_now reads real headlines and casings cleanly", () => {
  assert.equal(
    shortTitle("Senior Sales Manager @ Vanta | MBA | 8x President's Club"),
    "Senior Sales Manager"
  );
  assert.equal(
    shortTitle("Snr Sales Director, Vanta EMEA | Site-Lead for Vanta Dublin"),
    "Snr Sales Director"
  );
  assert.equal(
    shortTitle("Head of Sales Strategy at Anthropic"),
    "Head of Sales Strategy"
  );
  assert.equal(shortTitle("GTM Leader - South Europe at Harvey"), "GTM Leader");
  assert.equal(shortTitle("Site-Lead"), "Site-Lead");
  assert.ok(
    shortTitle(
      "Meet Computer by DevRev Your new AI teammate Technology Company Builder Scaler"
    ).length <= 41
  );
  assert.equal(uniqueNames("Hubspot, HubSpot, Gong"), "Hubspot, Gong");
});

// GET-11033 — ad exposure in the brief timeline.
test("the brief timeline adds the account's ads history", () => {
  const ads = {
    added_to_list_date: "2026-11-17",
    ad_days: [
      { date: "2026-11-10", impressions: 5, before_list: true },
      { date: "2026-11-20", impressions: 4 },
      { date: "2026-11-21", impressions: 6 },
      {
        date: "2026-11-25",
        impressions: 3,
        clicks: 2,
        landing_page_clicks: 1,
        engagements: 2
      }
    ],
    visits: [
      {
        activity_at: "2026-11-26T10:00:00.000Z",
        activity_type: "page_visit",
        ad_click_source: "ad",
        page_url: "https://thrive.com/demo?li_fat_id=abc",
        contact_name: "Matt"
      },
      {
        activity_at: "2026-11-27T10:00:00.000Z",
        activity_type: "form_submission",
        ad_click_source: "social",
        page_url: "https://thrive.com/news?utm_source=linkedin"
      }
    ]
  };
  const { timeline } = toBriefTimeline({
    account: { contacts: [] },
    outreach: {
      ads_timeline: ads,
      activities: [
        // Listed once, from ads_timeline.visits.
        {
          activity_type: "page_visit",
          activity_at: "2026-11-26T10:00:00Z",
          ad_click_source: "ad",
          subject: "https://thrive.com/demo?li_fat_id=abc"
        },
        {
          activity_type: "meeting",
          activity_at: "2026-11-30T20:00:00Z",
          subject: "Intro"
        }
      ]
    }
  });
  assert.deepEqual(
    timeline.map((item) => [item.date, item.type]),
    [
      ["2026-11-10", "ads_shown"],
      ["2026-11-17", "added_to_ads_list"],
      ["2026-11-20", "ads_shown"],
      ["2026-11-25", "ad_engagement"],
      ["2026-11-26", "ad_visit"],
      // An organic link from the platform's site is not an ad visit.
      ["2026-11-27", "social_visit"],
      ["2026-11-30", "meeting"]
    ]
  );
  assert.match(timeline[0].summary, /before added to list/);
  assert.equal(
    timeline[2].summary,
    "Shown ads on 2 days (2026-11-20 to 2026-11-21, 10 impressions)"
  );
  assert.equal(
    timeline[3].summary,
    "2 ad clicks, 1 website click, 2 engagements, 3 impressions"
  );
  assert.equal(timeline[4].actor, "Matt");
  assert.equal(
    timeline[4].summary,
    "Visited https://thrive.com/demo from an ad"
  );
  assert.match(timeline[5].summary, /^Filled a form on .* not an ad$/);
  // Tracking parameters (and the platform name) stay out of the output.
  assert.doesNotMatch(JSON.stringify(timeline), /linkedin/i);
  assert.ok(
    timeline.every((item) => item.attribution === "" || item.type === "meeting")
  );
});

test("a same-day ad visit lists before the meeting it led to", () => {
  const { timeline } = toBriefTimeline({
    account: { contacts: [] },
    outreach: {
      ads_timeline: {
        added_to_list_date: "2026-11-17",
        ad_days: [
          {
            date: "2026-12-05",
            impressions: 3,
            clicks: 1,
            landing_page_clicks: 1,
            engagements: 0,
            before_list: false
          }
        ],
        visits: [
          // Newest first, as the API sends them.
          {
            activity_at: "2026-12-05T15:00:00.000Z",
            activity_type: "page_visit",
            ad_click_source: "ad",
            page_url: "https://acme.com/pricing"
          },
          {
            activity_at: "2026-12-05T09:00:00.000Z",
            activity_type: "ad_click",
            ad_click_source: "ad",
            page_url: "Clicked ad in campaign"
          }
        ]
      },
      activities: [
        {
          activity_type: "meeting",
          activity_at: "2026-12-05T16:00:00.000Z",
          subject: "Demo"
        }
      ]
    }
  });
  assert.deepEqual(
    timeline
      .filter((item) => item.date === "2026-12-05")
      .map((item) => item.type),
    ["ad_engagement", "ad_click", "ad_visit", "meeting"]
  );
  const day = timeline.filter((item) => item.date === "2026-12-05");
  // An ad click row's CRM text is not a page.
  assert.equal(day[1].summary, "Clicked an ad");
  assert.equal(day[2].summary, "Visited https://acme.com/pricing from an ad");
});

test("an ad click from the platform's site is a social visit, not an ad", () => {
  const events = toBriefAdEvents({
    visits: [
      {
        activity_at: "2026-12-05T09:00:00.000Z",
        activity_type: "ad_click",
        ad_click_source: "social",
        page_url: "https://acme.com/pricing"
      }
    ]
  });
  assert.equal(events[0].type, "social_visit");
  assert.doesNotMatch(events[0].summary, /Clicked an ad/);
  assert.match(events[0].summary, /not an ad$/);
});

test("no ads timeline adds no ad events", () => {
  assert.deepEqual(toBriefAdEvents(null), []);
  const { timeline } = toBriefTimeline({
    account: { contacts: [] },
    outreach: {
      activities: [
        {
          activity_type: "page_visit",
          activity_at: "2026-11-26T10:00:00Z",
          ad_click_source: "ad"
        }
      ]
    }
  });
  assert.equal(timeline.length, 1);
});

test("the neutral signal types the review demo workspace gets read as plain lines", () => {
  const line = (signal_type) =>
    toWhatTheyDid(
      {
        contact_type: "Signal Contact",
        signals: [
          { signal_type, vendor_name: "Rival", signal_date: "2026-12-01" }
        ]
      },
      Date.parse("2026-12-16"),
      "2026-12-01"
    );
  assert.equal(line("Reaction"), "Reacted to Rival");
  assert.equal(line("Reply"), "Replied to Rival");
  assert.equal(line("Audience growth"), "Started tracking Rival");
  assert.equal(line("Network activity"), "Joined the network of Rival");
});
