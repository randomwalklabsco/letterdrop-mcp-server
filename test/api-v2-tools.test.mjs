// Every tool goes through the published API v2 and publishes people with
// business contact details only. These run the real client against an
// in-process API (test/fake-letterbox.mjs).
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";

import {
  businessEmailOf,
  neutralChannelLabel,
  normalizeRecommendedChannels,
  publishedColumnName,
  toPublishedRecord
} from "../dist/client/business-contact.js";
import {
  LetterboxApiError,
  isUnauthorizedError
} from "../dist/client/letterbox-client.js";
import { toolHandlers, toolSchemas, tools } from "../dist/tools/index.js";
import {
  INVALID_TOKEN_DESCRIPTION,
  toToolErrorResult
} from "../dist/tool-result.js";
import { envelope, fakeLetterbox, queryOf } from "./fake-letterbox.mjs";

const NETWORK_KEY = "contact_network_url";

const contactRow = (name, extra = {}) => ({
  contact_name: name,
  contact_job_title: "VP Finance",
  contact_type: "Signal Contact",
  contact_fit: "Strong fit",
  [NETWORK_KEY]: `https://example.com/in/${name.toLowerCase()}`,
  contact_work_email: `${name.toLowerCase()}@acme.com`,
  contact_personal_email: `${name.toLowerCase()}@gmail.com`,
  contact_phone_number: "+1 555 0100",
  contact_latest_signal_date: "2026-11-28",
  contact_first_signal_date: "2026-10-02",
  recommended_channels: "Network + Email",
  recommended_email: true,
  recommended_network: true,
  recommended_call: false,
  signals: [
    {
      signal_id: "sig_1",
      signal_type: "Comment",
      signal_summary: "Commented on a competitor post about payroll",
      signal_date: "2026-11-28",
      vendor_name: "Rival",
      signal_freshness: "Recent"
    }
  ],
  ...extra
});

const accountRow = (extra = {}) => ({
  account_id: "domain:acme.com",
  company_name: "Acme",
  company_domain: "acme.com",
  account_priority: "High",
  account_vendor_cycle_stage: "Early Stage",
  account_vendors: "Rival",
  account_icp_fit: true,
  account_signal_is_historic: false,
  account_contact_count: 2,
  latest_signal_date: "2026-11-28",
  crm_is_customer: false,
  crm_has_open_opp: false,
  outreach_started: false,
  contacts: [
    contactRow("Jane"),
    contactRow("Pat", { contact_work_email: "pat@yahoo.co.uk" })
  ],
  buying_committee: [
    contactRow("Cy", {
      contact_type: "Buying Committee",
      signals: [],
      recommended_channels: "Call",
      recommended_network: false,
      recommended_email: false,
      recommended_call: true
    })
  ],
  ...extra
});

// Every key a published person must never carry.
function assertBusinessOnly(value, where) {
  const text = JSON.stringify(value);
  assert.doesNotMatch(text, /contact_work_email|contact_phone_number/, where);
  assert.doesNotMatch(text, /personal/i, where);
  assert.doesNotMatch(text, /gmail\.com|yahoo\.co\.uk/, where);
  assert.doesNotMatch(text, /_network_url|recommended_network/, where);
  assert.doesNotMatch(text, /contact_latest_signal_date/, where);
}

// ── Business contact details ────────────────────────────────────────────────

test("consumer mailboxes are never a business email", () => {
  assert.equal(businessEmailOf("jane@acme.com"), "jane@acme.com");
  assert.equal(businessEmailOf("jane@gmail.com"), "");
  assert.equal(businessEmailOf("jane@yahoo.co.uk"), "");
  assert.equal(businessEmailOf("jane@outlook.de"), "");
  assert.equal(businessEmailOf("not-an-address"), "");
  assert.equal(businessEmailOf(undefined), "");
});

test("consumer mailboxes are caught by country domain, subdomain and relay", () => {
  for (const consumer of [
    "jane@aol.co.uk",
    "jane@gmx.at",
    "jane@gmx.fr",
    "jane@yandex.ua",
    "jane@protonmail.ch",
    "jane@msn.co.jp",
    "jane@comcast.net",
    "jane@att.net",
    "jane@sbcglobal.net",
    "jane@verizon.net",
    "jane@btinternet.com",
    "jane@bk.ru",
    "jane@inbox.ru",
    "jane@list.ru",
    "jane@foxmail.com",
    "jane@yeah.net",
    "jane@rediffmail.com",
    "jane@naver.com",
    "jane@hanmail.net",
    "jane@duck.com",
    "abc123@privaterelay.appleid.com",
    "jane@mail.comcast.net"
  ]) {
    assert.equal(businessEmailOf(consumer), "", consumer);
  }
  // A business domain that merely ends in a consumer name is kept.
  assert.equal(businessEmailOf("jane@notgmail.com"), "jane@notgmail.com");
  assert.equal(businessEmailOf("jane@eu.acme.com"), "jane@eu.acme.com");
});

test("a value holding more than one address is not published", () => {
  for (const mixed of [
    "a@acme.com; b@gmail.com",
    "a@acme.com, b@acme.com",
    "a@acme.com b@gmail.com",
    "a@b@acme.com",
    "jane doe@acme.com"
  ]) {
    assert.equal(businessEmailOf(mixed), "", mixed);
  }
  assert.equal(businessEmailOf("  jane@acme.com  "), "jane@acme.com");
});

test("channel flags fold onto the neutral keys through an allowlist", () => {
  assert.deepEqual(
    normalizeRecommendedChannels({ network: true, email: false, call: true }),
    { email: false, call: true, socialNetwork: true }
  );
  assert.deepEqual(normalizeRecommendedChannels({ renamed_upstream: false }), {
    socialNetwork: false
  });
  assert.equal(neutralChannelLabel("Network + Call"), "Social Network + Call");
  assert.equal(neutralChannelLabel("Email"), "Email");
  assert.equal(neutralChannelLabel(""), "");
  assert.equal(
    neutralChannelLabel("Anything", { email: true, socialNetwork: false }),
    "Email"
  );
});

test("a v2 person is published with business details and the signal names", () => {
  const person = toPublishedRecord(contactRow("Jane"));
  assert.equal(person.businessEmail, "jane@acme.com");
  assert.equal(person.businessPhone, "+1 555 0100");
  assert.equal(person.contact_profile_url, "https://example.com/in/jane");
  assert.equal(person.latestSignalDate, "2026-11-28");
  assert.equal(person.firstSignalDate, "2026-10-02");
  assert.equal(
    person.latestSignalSummary,
    "Commented on a competitor post about payroll"
  );
  assert.deepEqual(person.recommendedChannels, {
    call: false,
    email: true,
    socialNetwork: true
  });
  assert.equal(person.recommendedAction, "Social Network + Email");
  assert.deepEqual(person.signals[0], {
    signal_id: "sig_1",
    signalType: "Comment",
    signalDate: "2026-11-28",
    signalSummary: "Commented on a competitor post about payroll",
    vendorName: "Rival",
    isHistoric: false
  });
  assertBusinessOnly(person, "person");
  assert.equal(
    toPublishedRecord(contactRow("Pat", { contact_work_email: "p@gmail.com" }))
      .businessEmail,
    ""
  );
});

test("export columns are published under the same names", () => {
  assert.equal(publishedColumnName("contact_work_email"), "businessEmail");
  assert.equal(publishedColumnName("contact_phone_number"), "businessPhone");
  assert.equal(publishedColumnName("company_network_url"), "company_page_url");
  assert.equal(publishedColumnName(NETWORK_KEY), "contact_profile_url");
  assert.equal(
    publishedColumnName("recommended_channels"),
    "recommendedAction"
  );
  assert.equal(publishedColumnName("contact_personal_email"), null);
  assert.equal(publishedColumnName("company_domain"), "company_domain");
});

// ── Every tool that returns people ──────────────────────────────────────────

test("prioritize_accounts publishes business details only", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/accounts": envelope(
      { accounts: [accountRow()] },
      { pagination: { has_more: false, total: 1 } }
    )
  });
  const output = await toolHandlers.prioritize_accounts(client, {});
  const result = JSON.parse(output);
  const people = result.accounts[0].people;
  assert.equal(people[0].contact_profile_url, "https://example.com/in/jane");
  assert.deepEqual(people[0].recommendedChannels, {
    call: false,
    email: true,
    socialNetwork: true
  });
  assert.equal(people[0].has_business_email, true);
  // Pat's only address is a consumer mailbox: not a business email.
  const pat = people.find((person) => person.contact_name === "Pat");
  assert.equal(pat?.has_business_email, undefined);
  assertBusinessOnly(result, "prioritize_accounts");
  // The whole lists are asked for, so no field is named after a network.
  const fields = queryOf(calls[0]).fields[0].split(",");
  assert.ok(fields.includes("contacts") && fields.includes("buying_committee"));
  assert.ok(!fields.some((field) => field.startsWith("contacts.")));
});

test("get_account_brief publishes business details only", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/accounts/domain:acme.com": envelope({ account: accountRow() }),
    "GET /api/v2/accounts/domain:acme.com/outreach": envelope({
      outreach_summary: "Two emails",
      contact_activity: [
        {
          contact_name: "Jane",
          contact_work_email: "jane@gmail.com",
          outreach_last_outbound_at: "2026-11-29T10:00:00Z"
        }
      ],
      activities: []
    }),
    "GET /api/v2/accounts/domain:acme.com/opportunities": envelope({
      opportunities: []
    }),
    "GET /api/v2/accounts/domain:acme.com/buying-committee": envelope({
      buying_committee: [
        contactRow("Cy", { contact_type: "Buying Committee", signals: [] })
      ]
    }),
    "GET /api/v2/accounts/domain:acme.com/job-postings": envelope({
      job_postings: []
    })
  });
  const result = JSON.parse(
    await toolHandlers.get_account_brief(client, {
      account_id: "domain:acme.com"
    })
  );
  const jane = result.people.find((person) => person.contact_name === "Jane");
  assert.equal(jane.businessEmail, "jane@acme.com");
  assert.equal(jane.businessPhone, "+1 555 0100");
  assert.equal(jane.latestSignalDate, "2026-11-28");
  assert.equal(jane.contact_profile_url, "https://example.com/in/jane");
  const pat = result.people.find((person) => person.contact_name === "Pat");
  assert.equal(pat.businessEmail, "");
  // The outreach rows carry the person's address too: filtered the same way.
  assert.equal(result.outreach.contact_activity[0].businessEmail, "");
  assertBusinessOnly(result, "get_account_brief");
});

test("get_account_brief carries the account's team structure", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/accounts/domain:acme.com": envelope({ account: accountRow() }),
    "GET /api/v2/accounts/domain:acme.com/org-chart": envelope({
      account_id: "domain:acme.com",
      teams: [{ team_name: "Finance", team_size: 2 }],
      reporting_lines_inferred: true,
      crm_contacts_omitted: 0,
      people: [
        {
          person_id: "sam",
          manager_id: null,
          contact_name: "Sam",
          contact_job_title: "Director of Finance",
          contact_network_url: "https://example.com/in/sam",
          contact_team: "Finance",
          contact_seniority_level: 4,
          contact_sources: ["buying_committee", "crm"],
          contact_in_crm: true,
          outreach_contacted: true,
          outreach_last_contacted_date: "2026-11-02",
          outreach_contacted_by_email: "rep@example.com",
          vendor_names: []
        },
        {
          person_id: "ana",
          manager_id: "sam",
          contact_name: "Ana",
          contact_job_title: "Financial Analyst",
          contact_team: "Finance",
          contact_sources: ["signal"],
          vendor_names: ["PiedPiper"],
          contact_latest_signal_date: "2026-10-30"
        }
      ]
    })
  });
  const result = JSON.parse(
    await toolHandlers.get_account_brief(client, {
      account_id: "domain:acme.com",
      sections: ["org_chart"]
    })
  );
  assert.ok(calls.some((call) => call.path.endsWith("/org-chart")));
  assert.equal(result.org_chart.reporting_lines_inferred, true);
  assert.match(result.org_chart.note, /inferred from job titles/);
  assert.deepEqual(result.org_chart.teams, [
    { team_name: "Finance", team_size: 2 }
  ]);
  const [sam, ana] = result.org_chart.people;
  assert.equal(sam.contact_profile_url, "https://example.com/in/sam");
  assert.equal(sam.manager_id, null);
  assert.equal(ana.manager_id, "sam");
  assert.equal(ana.latestSignalDate, "2026-10-30");
  assert.deepEqual(ana.vendor_names, ["PiedPiper"]);
  // The rep's address is not a business detail of the account's people.
  assert.doesNotMatch(JSON.stringify(result), /rep@example\.com/);
  assertBusinessOnly(result, "get_account_brief");
});

test("get_account_brief survives a failed org chart read", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/accounts/domain:acme.com": envelope({ account: accountRow() })
  });
  const result = JSON.parse(
    await toolHandlers.get_account_brief(client, {
      account_id: "domain:acme.com",
      sections: ["summary", "org_chart"]
    })
  );
  assert.equal(result.found, true);
  assert.equal(result.org_chart, null);
});

test("find_accounts publishes the people it includes with business details only", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/accounts": envelope(
      { accounts: [accountRow()] },
      { pagination: { has_more: false } }
    )
  });
  const result = JSON.parse(
    await toolHandlers.find_accounts(client, {
      include: ["contacts", "buying_committee", "contact_info"],
      fields: ["company_name", "contacts", "buying_committee"]
    })
  );
  const [row] = result.accounts;
  assert.equal(row.contacts[0].businessEmail, "jane@acme.com");
  assert.equal(row.contacts[1].businessEmail, "");
  assert.equal(row.buying_committee[0].recommendedAction, "Call");
  assertBusinessOnly(result, "find_accounts");
});

test("export_audience refuses a contact export until letterbox filters the file", async () => {
  const { client, calls } = fakeLetterbox({});
  await assert.rejects(
    toolHandlers.export_audience(client, { format: "contacts" }),
    /format=contacts is not available yet/
  );
  assert.equal(calls.length, 0);
});

test("export_audience previews and names columns with business details only", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/accounts/export": envelope({
      format: "contacts",
      row_count: 2,
      accounts_read: 1,
      truncated: false,
      columns: [
        "contact_name",
        NETWORK_KEY,
        "contact_work_email",
        "contact_phone_number",
        "recommended_channels",
        "company_domain"
      ],
      preview: [
        {
          contact_name: "Jane",
          [NETWORK_KEY]: "https://example.com/in/jane",
          contact_work_email: "jane@gmail.com",
          contact_phone_number: "+1 555 0100",
          recommended_channels: "Network + Call",
          company_domain: "acme.com"
        }
      ],
      url: "https://files.example.com/export.csv"
    })
  });
  const result = JSON.parse(
    await toolHandlers.export_audience(client, { format: "domains" })
  );
  assert.deepEqual(result.columns, [
    "contact_name",
    "contact_profile_url",
    "businessEmail",
    "businessPhone",
    "recommendedAction",
    "company_domain"
  ]);
  assert.equal(result.preview[0].businessEmail, "");
  assert.equal(result.preview[0].recommendedAction, "Social Network + Call");
  assertBusinessOnly(result, "export_audience");
});

test("whats_changed reads only account fields and names no person", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/accounts": envelope(
      { accounts: [] },
      { pagination: { has_more: false, total: 0 } }
    )
  });
  const result = JSON.parse(
    await toolHandlers.whats_changed(client, { since: "2026-11-01" })
  );
  assert.equal(result.period.since, "2026-11-01");
  for (const call of calls) {
    assert.doesNotMatch(queryOf(call).fields?.[0] || "", /contact/);
  }
});

// ── Target accounts and vendors ─────────────────────────────────

test("target accounts are listed, added and removed over v2", async () => {
  const storedAccount = {
    id: "65f000000000000000000001",
    company_name: "Acme",
    company_domain: "acme.com",
    company_network_url: "https://example.com/company/acme",
    source: "upload",
    created_at: "2026-11-01T00:00:00.000Z"
  };
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/target-accounts": envelope(
      { target_accounts: [storedAccount] },
      { pagination: { total: 1, has_more: false, next_cursor: null } }
    ),
    // A domain-only account is stored with its domain as its name.
    "POST /api/v2/target-accounts": envelope({
      added: 1,
      rejected: [],
      target_accounts: [{ ...storedAccount, company_name: "acme.com" }]
    }),
    "DELETE /api/v2/target-accounts": envelope({
      removed: 1,
      removed_ids: [storedAccount.id],
      skipped: []
    })
  });

  const listed = JSON.parse(
    await toolHandlers.list_target_accounts(client, {
      search: "acme",
      limit: 10
    })
  );
  assert.deepEqual(listed.target_accounts[0], {
    id: storedAccount.id,
    company_name: "Acme",
    company_domain: "acme.com",
    company_page_url: "https://example.com/company/acme",
    source: "upload",
    created_at: "2026-11-01T00:00:00.000Z"
  });
  assert.deepEqual(listed.pagination, {
    total: 1,
    has_more: false,
    next_cursor: null
  });
  assert.deepEqual(queryOf(calls[0]), { search: ["acme"], page_size: ["10"] });

  const added = JSON.parse(
    await toolHandlers.add_target_accounts(client, {
      accounts: [{ company_domain: "acme.com", company_name: "Acme" }]
    })
  );
  assert.equal(added.added, 1);
  // Only the domain is sent: the API names a domain-only account after it.
  assert.deepEqual(calls[1].body, {
    accounts: [{ company_domain: "acme.com" }]
  });
  assert.equal(added.target_accounts[0].company_name, "acme.com");
  const addTool = tools.find((tool) => tool.name === "add_target_accounts");
  assert.deepEqual(
    Object.keys(addTool.inputSchema.properties.accounts.items.properties),
    ["company_domain"]
  );

  const removed = JSON.parse(
    await toolHandlers.remove_target_accounts(client, {
      company_domains: ["acme.com"]
    })
  );
  assert.equal(removed.removed, 1);
  assert.equal(calls[2].method, "DELETE");
  assert.deepEqual(calls[2].body, { company_domains: ["acme.com"] });
});

test("job changes are read over v2 with the page link under a neutral name", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/target-accounts/job-changes": envelope(
      {
        job_changes: [
          {
            id: "jc1",
            contact_name: "Jane Doe",
            contact_job_title: "VP Finance",
            [NETWORK_KEY]: "https://example.com/in/janedoe",
            contact_location: "Springfield",
            company_name: "Acme",
            company_domain: "acme.com",
            company_network_url: "https://example.com/company/acme",
            target_account_id: "ta1",
            change_type: "new_hire",
            started_role_on: "2026-10",
            first_seen_at: "2026-11-02T00:00:00.000Z",
            last_seen_at: "2026-11-20T00:00:00.000Z"
          }
        ]
      },
      { pagination: { has_more: true, next_cursor: "next" } }
    )
  });
  const result = JSON.parse(
    await toolHandlers.get_target_account_job_changes(client, {
      since: "2026-11-01",
      change_type: "new_hire",
      limit: 5
    })
  );
  assert.equal(
    result.job_changes[0].contact_profile_url,
    "https://example.com/in/janedoe"
  );
  assert.equal(
    result.job_changes[0].company_page_url,
    "https://example.com/company/acme"
  );
  assert.deepEqual(result.pagination, { has_more: true, next_cursor: "next" });
  // A person's own location is never published.
  assert.equal("contact_location" in result.job_changes[0], false);
  assert.deepEqual(queryOf(calls[0]), {
    since: ["2026-11-01"],
    change_type: ["new_hire"],
    page_size: ["5"]
  });
  assertBusinessOnly(result, "job changes");
});

test("vendors are read over v2", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/vendors": envelope({
      vendors: [
        {
          vendor_domain: "rival.com",
          vendor_name: "Rival",
          monitored_profiles: [
            {
              profile_type: "company",
              profile_network_url: "https://example.com/company/rival"
            }
          ]
        }
      ]
    })
  });
  const result = JSON.parse(await toolHandlers.list_vendors(client, {}));
  assert.deepEqual(result.vendors, [
    {
      vendor_domain: "rival.com",
      vendor_name: "Rival",
      monitored_profiles: [
        {
          profile_type: "company",
          profile_url: "https://example.com/company/rival"
        }
      ]
    }
  ]);
});

// ── Company context ─────────────────────────────────────────────────────────

test("company context is read and written over v2", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/company-context": envelope({
      company_description: "Acme makes payroll software.",
      who_we_sell_to: ""
    }),
    "PUT /api/v2/company-context": envelope({
      company_description: "Acme makes payroll software.",
      who_we_sell_to: "HR leaders",
      closed_won_profile_regenerating: true
    })
  });
  const read = JSON.parse(
    await toolHandlers.get_knowledge_base_company_context(client, {})
  );
  assert.deepEqual(read, {
    company_description: "Acme makes payroll software.",
    who_we_sell_to: ""
  });
  const written = JSON.parse(
    await toolHandlers.update_knowledge_base_company_context(client, {
      who_we_sell_to: "HR leaders"
    })
  );
  assert.equal(written.who_we_sell_to, "HR leaders");
  assert.equal(written.closed_won_profile_regenerating, true);
  assert.deepEqual(calls[1].body, { who_we_sell_to: "HR leaders" });
});

// ── Workspaces ──────────────────────────────────────────────────────────────

test("workspace tools map the v2 workspace shapes back to their own", async () => {
  const workspaceId = "65f0000000000000000000aa";
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/workspaces": envelope({
      workspaces: [
        {
          workspace_id: workspaceId,
          workspace_name: "Acme",
          workspace_domain: "acme.com",
          workspace_is_active: true
        },
        {
          workspace_id: "65f0000000000000000000bb",
          workspace_name: "Globex",
          workspace_domain: null,
          workspace_is_active: false
        }
      ]
    }),
    "PUT /api/v2/workspaces/active": envelope({
      workspace_id: workspaceId,
      workspace_name: "Acme",
      workspace_domain: "acme.com",
      workspace_is_active: true
    })
  });

  assert.deepEqual(await client.listWorkspaces(), [
    {
      publicationId: workspaceId,
      name: "Acme",
      domain: "acme.com",
      isActive: true
    },
    {
      publicationId: "65f0000000000000000000bb",
      name: "Globex",
      domain: null,
      isActive: false
    }
  ]);
  const listed = await toolHandlers.list_workspaces(client, {});
  assert.match(listed, /Acme — acme\.com \(id: `65f0+aa`\) \(active\)/);

  const switched = await toolHandlers.set_active_workspace(client, {
    publication_id: workspaceId
  });
  assert.match(switched, /switched to Acme \(id: `65f0+aa`\)/);
  const put = calls.find((call) => call.method === "PUT");
  assert.equal(put.path, "/api/v2/workspaces/active");
  assert.deepEqual(put.body, { workspace_id: workspaceId });
});

test("a refused workspace switch says what the user can do", async () => {
  const refusal = (status, code) => () => ({
    status,
    body: { error: { code, message: "Refused." } }
  });
  const noUser = fakeLetterbox({
    "PUT /api/v2/workspaces/active": refusal(422, "invalid_request")
  });
  await assert.rejects(
    toolHandlers.set_active_workspace(noUser.client, {
      publication_id: "65f0000000000000000000aa"
    }),
    /Sign in to Letterdrop again/
  );
  const noAccess = fakeLetterbox({
    "PUT /api/v2/workspaces/active": refusal(404, "workspace_not_found")
  });
  await assert.rejects(
    toolHandlers.set_active_workspace(noAccess.client, {
      publication_id: "65f0000000000000000000aa"
    }),
    /list_workspaces/
  );
  // A body the API rejects for its id is a typo, not a connection problem.
  const badId = fakeLetterbox({
    "PUT /api/v2/workspaces/active": () => ({
      status: 422,
      body: {
        error: {
          code: "invalid_request",
          message: "workspace_id: Invalid"
        }
      }
    })
  });
  await assert.rejects(
    toolHandlers.set_active_workspace(badId.client, {
      publication_id: "65f0000000000000000000aa"
    }),
    (error) =>
      /workspace_id: Invalid/.test(error.message) &&
      !/Sign in to Letterdrop again/.test(error.message)
  );
});

test("set_active_workspace takes only a workspace id, not a name", async () => {
  const { toolSchemas } = await import("../dist/tools/index.js");
  const schema = toolSchemas.set_active_workspace;
  assert.equal(
    schema.safeParse({ publication_id: "65F0000000000000000000aa" }).success,
    true
  );
  const byName = schema.safeParse({ publication_id: "Acme" });
  assert.equal(byName.success, false);
  assert.match(byName.error.issues[0].message, /list_workspaces/);
  const tool = tools.find((entry) => entry.name === "set_active_workspace");
  assert.equal(
    tool.inputSchema.properties.publication_id.pattern,
    "^[a-f0-9]{24}$"
  );
});

// ── Only /api/v2 ────────────────────────────────────────────────────────────

test("no client or tool source names an API path outside /api/v2", () => {
  for (const directory of ["src/client", "src/tools"]) {
    for (const file of readdirSync(directory)) {
      const source = readFileSync(`${directory}/${file}`, "utf8");
      assert.doesNotMatch(
        source,
        /["'`]\/api\/v[013-9]/,
        `${directory}/${file} names a non-v2 API path`
      );
    }
  }
});

// Arguments that get every tool past its own validation.
const SAMPLE_ARGUMENTS = {
  whats_changed: { since: "2026-11-01" },
  get_roi_report: { start_date: "2026-10-01", end_date: "2026-10-31" },
  get_account_brief: { account_id: "domain:acme.com" },
  update_account: { account_id: "domain:acme.com", action: "claim" },
  add_target_accounts: { accounts: [{ company_domain: "acme.com" }] },
  remove_target_accounts: { company_domains: ["acme.com"] },
  update_knowledge_base_buyer_filters: {
    decision_makers: { job_titles: ["CFO"] }
  },
  update_knowledge_base_company_context: { who_we_sell_to: "HR leaders" },
  set_active_workspace: { publication_id: "65f0000000000000000000aa" }
};

test("every tool calls only /api/v2 paths", async () => {
  const seenPaths = [];
  for (const tool of tools) {
    // Answer everything with an empty envelope; a tool may then fail on the
    // empty data, which is fine: only the paths it asked for matter here.
    const answerAll = () => ({ status: 200, body: envelope({}) });
    const routesProxy = new Proxy({}, { get: () => answerAll });
    const recorder = fakeLetterbox(routesProxy);
    try {
      await toolHandlers[tool.name](
        recorder.client,
        SAMPLE_ARGUMENTS[tool.name] || {}
      );
    } catch {
      // see above
    }
    assert.ok(recorder.calls.length > 0, `${tool.name} made no API call`);
    for (const call of recorder.calls) {
      assert.match(call.path, /^\/api\/v2\//, `${tool.name}: ${call.path}`);
      seenPaths.push(call.path);
    }
  }
  assert.ok(seenPaths.length >= tools.length);
});

// ── An expired token ────────────────────────────────────────────────────────

test("a 401 from the API becomes a reconnect challenge on the tool result", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/company-context": () => ({
      status: 401,
      body: { error: { code: "unauthorized", message: "Token expired" } }
    })
  });
  let caught;
  try {
    await toolHandlers.get_knowledge_base_company_context(client, {});
  } catch (error) {
    caught = error;
  }
  // The tool wraps the error with context; the status survives as its cause.
  assert.ok(caught);
  assert.equal(isUnauthorizedError(caught), true);

  const prmUrl =
    "https://mcp.example.com/.well-known/oauth-protected-resource/mcp";
  const result = toToolErrorResult(caught, prmUrl);
  assert.equal(result.isError, true);
  assert.match(result.content[0].text, /sign in to Letterdrop again/i);
  assert.deepEqual(result._meta["mcp/www_authenticate"], [
    `Bearer resource_metadata="${prmUrl}", error="invalid_token", error_description="${INVALID_TOKEN_DESCRIPTION}"`
  ]);
});

test("any other failure is an error result without a challenge", () => {
  const result = toToolErrorResult(
    new LetterboxApiError("Rate limited", 429, "rate_limited"),
    "https://mcp.example.com/.well-known/oauth-protected-resource"
  );
  assert.equal(result.isError, true);
  assert.equal(result._meta, undefined);
  assert.equal(result.content[0].text, "Error: Rate limited");
});

// ── activity toward the team, and workflows ────────────────────────────────────

test("activity leads are read over v2 with the old argument names", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/engagements": envelope(
      {
        engagements: [
          {
            engagement_type: "comment",
            engagement_date: "2026-12-01T10:00:00.000Z",
            contact_name: "Jane Doe",
            contact_job_title: "VP Finance",
            contact_seniority: "VP",
            contact_country: "United States",
            contact_region: "California",
            [NETWORK_KEY]: "https://example.com/in/janedoe",
            contact_personal_email: "jane@gmail.com",
            company_name: "Acme",
            company_domain: "acme.com",
            company_industry: "Software",
            company_size: "51-200",
            company_hq_country: "United States",
            engaged_with_name: "Sam Seller",
            post_url: "https://example.com/posts/1",
            comment_text: "Great point"
          }
        ]
      },
      { pagination: { total: 120, has_more: true, next_cursor: "next" } }
    )
  });
  const result = JSON.parse(
    await toolHandlers.get_activity_leads(client, {
      start_date: "2026-11-01",
      activity_types: ["comment", "followed_company", "organization_follower"],
      job_titles: ["VP Finance"],
      locations: ["United States"],
      limit: 10
    })
  );
  const [lead] = result.leads;
  assert.equal(lead.contact_profile_url, "https://example.com/in/janedoe");
  assert.equal(lead.comment_text, "Great point");
  assert.equal(lead.engaged_with_name, "Sam Seller");
  assertBusinessOnly(result, "activity leads");
  assert.deepEqual(result.pagination, {
    total: 120,
    has_more: true,
    next_cursor: "next"
  });
  assert.deepEqual(queryOf(calls[0]), {
    start_date: ["2026-11-01"],
    engagement_type: ["comment", "company_follow"],
    contact_job_titles: ["VP Finance"],
    contact_countries: ["United States"],
    page_size: ["10"]
  });
});

test("activity leads pass through neutral field names and accept neutral activity types", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/engagements": envelope(
      {
        engagements: [
          {
            engagement_type: "activity",
            engagement_date: "2026-12-01T10:00:00.000Z",
            contact_name: "Jane Doe",
            engaged_with_name: "Sam Seller",
            activity_url: "https://example.com/items/1",
            activity_text: "Great point"
          }
        ]
      },
      { pagination: { total: 1, has_more: false, next_cursor: null } }
    )
  });
  const result = JSON.parse(
    await toolHandlers.get_activity_leads(client, {
      activity_types: [
        "reaction",
        "reply",
        "audience_growth",
        "page_activity",
        "network_activity"
      ]
    })
  );
  const [lead] = result.leads;
  assert.equal(lead.engagement_type, "activity");
  assert.equal(lead.activity_url, "https://example.com/items/1");
  assert.equal(lead.activity_text, "Great point");
  assert.equal("post_url" in lead, false);
  assert.equal("comment_text" in lead, false);
  assert.deepEqual(queryOf(calls[0]).engagement_type, [
    "like",
    "comment",
    "follow",
    "company_follow",
    "connection_accepted"
  ]);
});

test("tool descriptions and listed values avoid social-network action words", () => {
  const banned =
    /\b(likes?|liked|comments?|commented|follow(s|ed|ers?|ing)?|posts?|posted|connect(s|ed|ion|ions)?|reconnect\w*)\b/i;
  const listed = JSON.stringify(
    tools.map((tool) => ({
      title: tool.title,
      description: tool.description,
      inputSchema: tool.inputSchema
    }))
  );
  assert.doesNotMatch(listed, banned);
});

test("seniorities the API does not know become job titles; end_date covers the day", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/engagements": envelope(
      { engagements: [] },
      { pagination: { total: 0, has_more: false, next_cursor: null } }
    )
  });
  await toolHandlers.get_activity_leads(client, {
    start_date: "2026-11-01",
    end_date: "2026-11-30",
    activity_types: ["follow", "follower", "company_follow"],
    seniorities: ["director", "VP", "C-Level", "Owner/Partner"],
    job_titles: ["Head of Growth"]
  });
  await toolHandlers.get_activity_leads(client, {
    end_date: "2026-11-30T12:00:00Z"
  });
  assert.deepEqual(queryOf(calls[0]), {
    start_date: ["2026-11-01"],
    end_date: ["2026-11-30T23:59:59.999Z"],
    engagement_type: ["follow", "company_follow"],
    contact_job_titles: ["Head of Growth", "VP", "C-Level"],
    contact_seniorities: ["Director", "Owner / Partner"]
  });
  assert.deepEqual(queryOf(calls[1]), { end_date: ["2026-11-30T12:00:00Z"] });
});

test("the extended server's offset and publication_id are refused, not dropped", async () => {
  const { client, calls } = fakeLetterbox({});
  await assert.rejects(
    () =>
      toolHandlers.get_activity_leads(
        client,
        toolSchemas.get_activity_leads.parse({ offset: 50 })
      ),
    /offset is no longer supported.*cursor/
  );
  await assert.rejects(
    () =>
      toolHandlers.get_activity_leads(
        client,
        toolSchemas.get_activity_leads.parse({ publication_id: "p2" })
      ),
    /publication_id is no longer supported.*set_active_workspace/
  );
  assert.equal(calls.length, 0);
});

test("the extended server's defaults, offset 0 and no publication_id, still read page 1", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/engagements": envelope(
      { engagements: [] },
      { pagination: { total: 0, has_more: false, next_cursor: null } }
    )
  });
  for (const args of [
    { offset: 0 },
    { offset: "0" },
    { offset: null, publication_id: null },
    { publication_id: "" }
  ]) {
    await toolHandlers.get_activity_leads(
      client,
      toolSchemas.get_activity_leads.parse(args)
    );
  }
  assert.equal(calls.length, 4);
  for (const call of calls) assert.deepEqual(queryOf(call), {});
});

test("a workflow and one person's run are read over v2", async () => {
  const workflow = {
    workflow_id: "wf1",
    workflow_name: "Engaged leads",
    workflow_status: "active",
    steps: [
      {
        step_id: "n1",
        step_kind: "source",
        step_label: "Post engagers",
        next_step_ids: ["n2"]
      }
    ]
  };
  const run = {
    workflow_run_id: "run1",
    workflow_id: "wf1",
    run_matched_by: "email",
    contact_name: "Jane Doe",
    [NETWORK_KEY]: "https://example.com/in/janedoe",
    run_status: "Completed",
    run_last_step:
      "AI Question (Not satisfied: the lead's email jane@gmail.com is not a work address)",
    steps: [
      {
        step_id: "n2",
        step_kind: "filter",
        step_status: "Failed",
        step_reason: "Title is not on the buyer list",
        step_details: []
      },
      {
        step_id: "n3",
        step_kind: "action",
        step_status: "Completed",
        step_status_details: "Contact info retrieved for jane@gmail.com",
        step_reason: "Work email jane@acme.com",
        step_details: [
          "Email available: jane@gmail.com",
          "Email available: jane@yahoo.co.uk",
          "Phone available: +1 (415) 555-0100",
          "Checked 2026-11-24 10:00",
          "Company size: 5001-10000",
          "Ran on 24-11-2026 10:00",
          "Found on 2026-11-24 (415) 555-0199",
          "Post: https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567/"
        ]
      }
    ]
  };
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/workflows/wf1": envelope(workflow),
    "GET /api/v2/workflows/wf1/runs/lookup": envelope(run)
  });
  const gotWorkflow = JSON.parse(
    await toolHandlers.get_workflow(client, { workflow_id: "wf1" })
  );
  assert.deepEqual(gotWorkflow, workflow);

  const gotRun = JSON.parse(
    await toolHandlers.get_workflow_lead_execution(client, {
      workflow_id: "wf1",
      lead: "jane@acme.com"
    })
  );
  assert.equal(gotRun.steps[0].step_reason, "Title is not on the buyer list");
  assert.deepEqual(gotRun.steps[1].step_details, [
    "Email available: [email hidden]",
    "Email available: [email hidden]",
    "Phone available: [phone hidden]",
    "Checked 2026-11-24 10:00",
    "Company size: 5001-10000",
    "Ran on 24-11-2026 10:00",
    "Found on 2026-11-24 [phone hidden]",
    "Post: https://www.linkedin.com/feed/update/urn:li:activity:7212345678901234567/"
  ]);
  assert.equal(
    gotRun.run_last_step,
    "AI Question (Not satisfied: the lead's email [email hidden] is not a work address)"
  );
  assert.equal(gotRun.steps[1].step_reason, "Work email jane@acme.com");
  assert.doesNotMatch(JSON.stringify(gotRun), /555-0100/);
  assert.equal(gotRun.contact_profile_url, "https://example.com/in/janedoe");
  assertBusinessOnly(gotRun, "workflow run");
  assert.deepEqual(queryOf(calls[1]), { contact: ["jane@acme.com"] });
});

test("the activity and workflow tools are read-only", () => {
  for (const name of [
    "get_activity_leads",
    "get_workflow",
    "get_workflow_lead_execution"
  ]) {
    const tool = tools.find((candidate) => candidate.name === name);
    assert.equal(tool.annotations.readOnlyHint, true, name);
    assert.equal(tool.annotations.destructiveHint, false, name);
    assert.equal(tool.annotations.openWorldHint, false, name);
  }
});

test("get_public_profile looks up the URL and publishes without the person's own location", async () => {
  const profile = {
    contact_name: "Jane Doe",
    contact_job_title: "VP Customer Experience",
    contact_location: "London, England, United Kingdom",
    [NETWORK_KEY]: "https://example.com/in/jane-doe",
    contact_about: "I build support teams.",
    contact_skills: ["Support"],
    contact_interests: [],
    contact_follower_count: 4210,
    positions: [
      {
        company_name: "Acme",
        company_domain: "acme.com",
        company_network_url: "https://example.com/company/acme",
        position_title: "VP Customer Experience",
        position_location: "London",
        position_start_month: "2024-03",
        position_end_month: "",
        position_is_current: true
      }
    ],
    education: [],
    projects: [],
    content: [
      {
        content_id: "c-1",
        content_url: "https://example.com/content/1",
        content_date: "2026-12-02",
        content_text: "Video support cut repeat visits.",
        content_type: "original",
        content_reaction_count: 87,
        content_comment_count: 12
      }
    ]
  };
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/public-profiles/lookup": envelope({ public_profile: profile })
  });

  const got = JSON.parse(
    await toolHandlers.get_public_profile(
      client,
      toolSchemas.get_public_profile.parse({
        profile_url: " https://www.example.com/in/jane-doe ",
        content_within_days: 30,
        max_content: 5
      })
    )
  );

  const query = queryOf(calls[0]);
  assert.deepEqual(Object.keys(query).sort(), [
    "contact_linkedin_url",
    "content_within_days",
    "max_content"
  ]);
  assert.deepEqual(query.content_within_days, ["30"]);
  assert.deepEqual(query.max_content, ["5"]);
  assert.equal(got.data_as_of, "2026-12-01T00:00:00.000Z");
  assert.equal(got.public_profile.contact_location, undefined);
  assert.equal(
    got.public_profile.contact_profile_url,
    "https://example.com/in/jane-doe"
  );
  assert.equal(
    got.public_profile.positions[0].company_page_url,
    "https://example.com/company/acme"
  );
  assert.equal(got.public_profile.positions[0].position_location, "London");
  assert.equal(got.public_profile.content[0].content_type, "original");
});

test("get_public_profile sends only the URL by default and reports a missing profile neutrally", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/public-profiles/lookup": () => ({
      status: 404,
      body: {
        error: {
          code: "public_profile_not_found",
          message: "No public profile found for that URL."
        }
      }
    })
  });
  await assert.rejects(
    toolHandlers.get_public_profile(client, { profile_url: "x/in/gone" }),
    (error) =>
      error instanceof LetterboxApiError &&
      error.status === 404 &&
      error.code === "public_profile_not_found" &&
      error.message === "No public profile found for that URL."
  );
  assert.deepEqual(Object.keys(queryOf(calls[0])), ["contact_linkedin_url"]);
});

test("get_public_profile explains a rejected URL in its own parameter names", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/public-profiles/lookup": () => ({
      status: 422,
      body: {
        error: {
          code: "invalid_request",
          message:
            "contact_linkedin_url: must be a person's profile URL; max_content: Number must be less than or equal to 100"
        }
      }
    })
  });
  await assert.rejects(
    toolHandlers.get_public_profile(client, {
      profile_url: "https://example.com/company/acme"
    }),
    (error) =>
      error.status === 422 &&
      // The API's own reasons survive, in the tool's parameter names.
      error.message ===
        "profile_url: must be a person's profile URL; max_content: Number must be less than or equal to 100" &&
      !/linkedin/i.test(error.message)
  );
});

test("get_public_profile is a read-only tool whose text never names the network", () => {
  const tool = tools.find(
    (candidate) => candidate.name === "get_public_profile"
  );
  assert.equal(tool.title, "Get Public Profile");
  assert.equal(tool.annotations.readOnlyHint, true);
  assert.equal(tool.annotations.destructiveHint, false);
  assert.equal(tool.annotations.openWorldHint, true);
  assert.deepEqual(tool.inputSchema.required, ["profile_url"]);
  const published = JSON.stringify({
    description: tool.description,
    inputSchema: tool.inputSchema
  });
  assert.doesNotMatch(published, /linked ?in|posts?\b|scrap/i);
  assert.match(tool.description, /get_account_brief/);
  assert.throws(() =>
    toolSchemas.get_public_profile.parse({
      profile_url: "https://example.com/in/x",
      max_content: 101
    })
  );
  assert.throws(() =>
    toolSchemas.get_public_profile.parse({
      profile_url: "https://example.com/in/x",
      content_within_days: 0
    })
  );
});
