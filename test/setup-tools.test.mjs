// The setup tools call /api/v2/setup* and pass the API's answers (and
// refusals) through. What they add: the tool for each step an agent can do,
// extra reads folded into the status, and a dry run before finishing.
import assert from "node:assert/strict";
import test from "node:test";

import { SETUP_SIGN_IN_STEPS, SETUP_STEP_TOOLS } from "../dist/tools/setup.js";
import { toolHandlers, toolSchemas, tools } from "../dist/tools/index.js";
import {
  LETTERDROP_ORCHESTRATION_PLAYBOOK,
  SERVER_INSTRUCTIONS,
  WHAT_TO_DO_SECTION
} from "../dist/playbook.js";
import { isUnauthorizedError } from "../dist/client/letterbox-client.js";
import { envelope, fakeLetterbox, queryOf } from "./fake-letterbox.mjs";

const finishSetupInput = tools.find(
  (tool) => tool.name === "finish_setup"
).inputSchema;

const step = (name, status, needsPerson, extra = {}) => ({
  step: name,
  status,
  required: true,
  needs_person: needsPerson,
  next_step: status === "todo" ? `Do ${name}.` : "",
  connect_url: "",
  ...extra
});

const STATUS = {
  workspace_id: "w1",
  workspace_name: "Acme",
  complete: false,
  ready_to_finish: false,
  finish_blockers: ["competitors", "lead_destination"],
  steps: [
    step("crm", "todo", true, {
      connect_url: "https://app.letterdrop.com/w1/settings/integrations"
    }),
    step("buyer_filters", "done", false),
    step("who_we_sell_to", "todo", false),
    step("competitors", "todo", false),
    step("lead_destination", "todo", false),
    step("slack", "todo", true),
    step("monitoring", "todo", false)
  ],
  saved: { competitor_domains: [], monitoring_on: false }
};

const apiError = (status, code, message) => () => ({
  status,
  body: { error: { code, message } }
});

test("every setup step's tool is one this server registers", () => {
  const registered = new Set(tools.map((tool) => tool.name));
  for (const [stepName, toolName] of Object.entries(SETUP_STEP_TOOLS)) {
    assert.ok(registered.has(toolName), `${stepName} points at ${toolName}`);
  }
});

test("get_setup_status names the tool for each step the agent can still do", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/setup-status": envelope(STATUS)
  });
  const status = JSON.parse(await toolHandlers.get_setup_status(client, {}));
  assert.equal(calls.length, 1);
  assert.deepEqual(
    status.steps.map((entry) => [entry.step, entry.tool]),
    [
      // A browser sign-in: no tool, the link instead.
      ["crm", undefined],
      // Done: nothing left to call.
      ["buyer_filters", undefined],
      ["who_we_sell_to", "update_knowledge_base_company_context"],
      ["competitors", "update_setup"],
      ["lead_destination", "update_setup"],
      ["slack", undefined],
      ["monitoring", "finish_setup"]
    ]
  );
  assert.equal(
    status.steps[0].connect_url,
    "https://app.letterdrop.com/w1/settings/integrations"
  );
  assert.deepEqual(status.finish_blockers, ["competitors", "lead_destination"]);
});

test("get_setup_status names the sign-in link tool on the sign-ins it has a link for", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/setup-status": envelope({
      ...STATUS,
      steps: [
        ...STATUS.steps,
        // The ad platform's sign-in has no direct link.
        step("ads", "todo", true),
        // Signed in already: nothing to hand out.
        step("slack", "done", true)
      ]
    })
  });
  const status = JSON.parse(await toolHandlers.get_setup_status(client, {}));
  assert.deepEqual(
    status.steps.map((entry) => [
      entry.step,
      entry.status,
      entry.sign_in_tool,
      entry.sign_in_integrations
    ]),
    [
      ["crm", "todo", "create_sign_in_link", ["hubspot", "salesforce"]],
      ["buyer_filters", "done", undefined, undefined],
      ["who_we_sell_to", "todo", undefined, undefined],
      ["competitors", "todo", undefined, undefined],
      ["lead_destination", "todo", undefined, undefined],
      ["slack", "todo", "create_sign_in_link", ["slack"]],
      ["monitoring", "todo", undefined, undefined],
      ["ads", "todo", undefined, undefined],
      ["slack", "done", undefined, undefined]
    ]
  );
  // The step's own link stays: the sign-in link is an addition.
  assert.equal(
    status.steps[0].connect_url,
    "https://app.letterdrop.com/w1/settings/integrations"
  );
});

test("every sign-in the status offers is one create_sign_in_link accepts", () => {
  assert.ok(tools.some((tool) => tool.name === "create_sign_in_link"));
  const offered = Object.values(SETUP_SIGN_IN_STEPS).flat();
  assert.deepEqual([...offered].sort(), ["hubspot", "salesforce", "slack"]);
  for (const integration of offered) {
    assert.ok(toolSchemas.create_sign_in_link.parse({ integration }));
  }
  assert.deepEqual(
    [
      ...tools.find((tool) => tool.name === "create_sign_in_link").inputSchema
        .properties.integration.enum
    ].sort(),
    [...offered].sort()
  );
});

test("create_sign_in_link asks the API for one sign-in link and passes the answer through", async () => {
  const answer = {
    integration: "salesforce",
    sign_in_url: "https://login.salesforce.com/services/oauth2/authorize?x=1",
    expires_in_minutes: 30,
    letterdrop_login_required: false,
    next_step: "Give the user this link."
  };
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/setup/sign-in-link": envelope(answer)
  });
  const link = JSON.parse(
    await toolHandlers.create_sign_in_link(
      client,
      toolSchemas.create_sign_in_link.parse({
        integration: "salesforce",
        salesforce_sandbox: true
      })
    )
  );
  assert.deepEqual(link, answer);
  assert.deepEqual(calls[0].body, {
    integration: "salesforce",
    salesforce_sandbox: true
  });

  await toolHandlers.create_sign_in_link(
    client,
    toolSchemas.create_sign_in_link.parse({ integration: "slack" })
  );
  // Nothing but the integration is sent: the workspace is the signed-in one.
  assert.deepEqual(calls[1].body, { integration: "slack" });

  for (const args of [
    {},
    { integration: "linkedin_ads" },
    { integration: "slack", salesforce_sandbox: true },
    { integration: "hubspot", salesforce_sandbox: false },
    { integration: "salesforce", workspace_id: "w2" },
    { integration: "salesforce", salesforce_sandbox: "yes" }
  ]) {
    assert.throws(
      () => toolSchemas.create_sign_in_link.parse(args),
      JSON.stringify(args)
    );
  }
  assert.deepEqual(
    tools.find((tool) => tool.name === "create_sign_in_link").inputSchema
      .required,
    ["integration"]
  );
});

test("a sign-in link the API refuses says why, with the page to use instead", async () => {
  const { client } = fakeLetterbox({
    "POST /api/v2/setup/sign-in-link": apiError(
      409,
      "already_connected",
      "HubSpot is already this workspace's CRM, so there is no sign-in to do. Changing it is done on the Integrations page: https://app.letterdrop.com/w1/settings/integrations"
    )
  });
  await assert.rejects(
    toolHandlers.create_sign_in_link(client, { integration: "salesforce" }),
    /already this workspace's CRM.*settings\/integrations/
  );
});

test("create_sign_in_link is a write that stores nothing and reaches no outside system", () => {
  const { annotations } = tools.find(
    (tool) => tool.name === "create_sign_in_link"
  );
  assert.deepEqual(
    {
      readOnlyHint: annotations.readOnlyHint,
      destructiveHint: annotations.destructiveHint,
      idempotentHint: annotations.idempotentHint,
      openWorldHint: annotations.openWorldHint
    },
    {
      // It hands out a credential, so a read-only grant never sees it.
      readOnlyHint: false,
      destructiveHint: false,
      idempotentHint: true,
      openWorldHint: false
    }
  );
});

test("a lead destination that waits on a CRM sign-in gets no tool", async () => {
  const { client } = fakeLetterbox({
    "GET /api/v2/setup-status": envelope({
      ...STATUS,
      steps: [step("lead_destination", "todo", true)]
    })
  });
  const status = JSON.parse(await toolHandlers.get_setup_status(client, {}));
  assert.equal(status.steps[0].tool, undefined);
});

test("get_setup_status folds in the extra reads, and reports one that cannot be read", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/setup-status": envelope(STATUS),
    "GET /api/v2/setup/slack-channels": apiError(
      409,
      "not_connected",
      "Slack is not connected. Ask a workspace admin to connect it."
    ),
    "GET /api/v2/setup/sample-lead": envelope({
      payload_version: "v2",
      sample: { account_name: "Acme Corp" }
    }),
    "GET /api/v2/setup/customer-field": envelope({ mode: "closed_won_deals" }),
    "GET /api/v2/setup/crm-fields": envelope({
      crm: "hubspot",
      fields: [{ name: "ltrd_guessed_stage", status: "missing" }]
    })
  });
  const args = toolSchemas.get_setup_status.parse({
    include: ["slack_channels", "sample_lead", "customer_field", "crm_fields"],
    slack_channel_name_contains: "leads"
  });
  const status = JSON.parse(await toolHandlers.get_setup_status(client, args));

  assert.deepEqual(status.slack_channels, {
    unavailable: "Slack is not connected. Ask a workspace admin to connect it."
  });
  assert.equal(status.sample_lead.sample.account_name, "Acme Corp");
  assert.equal(status.customer_field.mode, "closed_won_deals");
  assert.equal(status.crm_fields.fields[0].name, "ltrd_guessed_stage");
  assert.equal(status.workspace_name, "Acme");
  assert.equal(status.steps.length, STATUS.steps.length);
  assert.equal(calls.length, 5);
  const channelsCall = calls.find(
    (call) => call.path === "/api/v2/setup/slack-channels"
  );
  assert.deepEqual(queryOf(channelsCall), { name_contains: ["leads"] });
  assert.throws(() => toolSchemas.get_setup_status.parse({ include: ["x"] }));
});

test("a part left out is not read, and a refused token on a part fails the whole call", async () => {
  const plain = fakeLetterbox({
    "GET /api/v2/setup-status": envelope(STATUS)
  });
  const status = JSON.parse(
    await toolHandlers.get_setup_status(plain.client, {
      include: ["sample_lead", "sample_lead"]
    })
  );
  // Asked for twice, read once; a part that 404s is reported in place.
  assert.equal(plain.calls.length, 2);
  assert.deepEqual(status.sample_lead, { unavailable: "Not found" });
  assert.equal(status.crm_fields, undefined);

  // A 401 is the sign-in's problem: it must reach the client as the
  // sign-in-again challenge, not hide inside an "unavailable" part.
  const expired = fakeLetterbox({
    "GET /api/v2/setup-status": envelope(STATUS),
    "GET /api/v2/setup/sample-lead": envelope({ sample: {} }),
    "GET /api/v2/setup/crm-fields": apiError(
      401,
      "unauthorized",
      "Token expired"
    )
  });
  await assert.rejects(
    toolHandlers.get_setup_status(expired.client, {
      include: ["sample_lead", "crm_fields"]
    }),
    (error) => {
      assert.equal(isUnauthorizedError(error), true);
      return true;
    }
  );
});

test("update_setup puts only what was given and returns the status with tools", async () => {
  const { client, calls } = fakeLetterbox({
    "PUT /api/v2/setup": envelope({
      ...STATUS,
      steps: [
        step("competitors", "done", false),
        step("monitoring", "todo", false)
      ]
    })
  });
  const args = toolSchemas.update_setup.parse({
    competitor_domains: ["gong.io"],
    tracked_roles: ["account_executive"]
  });
  const status = JSON.parse(await toolHandlers.update_setup(client, args));
  assert.deepEqual(calls[0].body, {
    competitor_domains: ["gong.io"],
    tracked_roles: ["account_executive"]
  });
  assert.deepEqual(
    status.steps.map((entry) => entry.tool),
    [undefined, "finish_setup"]
  );
});

test("update_setup refuses an empty call, an unknown key and an unknown value before the API", () => {
  for (const args of [
    {},
    { enabled: true },
    { lead_destination: "email" },
    { tracked_roles: ["janitor"] },
    // The wizard's contact scope changes nothing, so it is not offered.
    { contact_scope: "signal_contacts_only" },
    { crm_delivery: { owner: {} } },
    { crm_delivery: { signal_fields: { revenue: "Revenue__c" } } }
  ]) {
    assert.throws(
      () => toolSchemas.update_setup.parse(args),
      JSON.stringify(args)
    );
  }
  assert.ok(
    toolSchemas.update_setup.parse({
      lead_destination: "salesforce",
      crm_delivery: {
        record_type: "lead",
        owner: { strategy: "round_robin", owner_emails: ["a@acme.com"] },
        signal_fields: { priority: "Priority__c" }
      }
    })
  );
});

test("the API's refusal reaches the model in its own words", async () => {
  const { client } = fakeLetterbox({
    "PUT /api/v2/setup": apiError(
      409,
      "setup_already_finished",
      "Setup is finished and monitoring is on for this workspace."
    ),
    "POST /api/v2/setup/crm-fields": apiError(
      403,
      "forbidden",
      "You do not have permission to change this workspace's CRM."
    )
  });
  await assert.rejects(
    toolHandlers.update_setup(client, { competitor_domains: ["gong.io"] }),
    /Setup is finished and monitoring is on/
  );
  await assert.rejects(
    toolHandlers.create_crm_fields(client, { fields: ["ltrd_guessed_stage"] }),
    /do not have permission to change this workspace's CRM/
  );
});

test("finish_setup without confirm is a dry run: it reads, and turns nothing on", async () => {
  const { client, calls } = fakeLetterbox({
    "GET /api/v2/setup-status": envelope({
      ...STATUS,
      ready_to_finish: true,
      finish_blockers: [],
      saved: { competitor_domains: ["gong.io"], monitoring_on: false }
    })
  });
  for (const args of [{}, { confirm: false }]) {
    const result = JSON.parse(await toolHandlers.finish_setup(client, args));
    assert.equal(result.finished, false);
    assert.equal(result.needs_confirmation, true);
    // The workspace the user is about to say yes to, by name and id.
    assert.equal(result.workspace_id, "w1");
    assert.equal(result.workspace_name, "Acme");
    assert.equal(result.ready_to_finish, true);
    assert.deepEqual(result.saved.competitor_domains, ["gong.io"]);
    assert.match(result.what_finishing_does, /invitations to those people/);
    assert.match(result.next_step, /confirm: true and this workspace_id/);
  }
  assert.deepEqual(
    calls.map((call) => call.method),
    ["GET", "GET"]
  );
});

test("the dry run says when setup cannot finish yet, or is already live", async () => {
  const blocked = fakeLetterbox({
    "GET /api/v2/setup-status": envelope(STATUS)
  });
  const blockedResult = JSON.parse(
    await toolHandlers.finish_setup(blocked.client, {})
  );
  assert.equal(blockedResult.ready_to_finish, false);
  assert.deepEqual(blockedResult.finish_blockers, [
    "competitors",
    "lead_destination"
  ]);
  assert.match(blockedResult.next_step, /cannot finish yet/);

  const live = fakeLetterbox({
    "GET /api/v2/setup-status": envelope({
      ...STATUS,
      finish_blockers: [],
      saved: { monitoring_on: true }
    })
  });
  const liveResult = JSON.parse(
    await toolHandlers.finish_setup(live.client, {})
  );
  assert.match(liveResult.next_step, /already on/);
});

test("finish_setup with confirm names the workspace the user agreed to", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/setup/finish": envelope({
      ...STATUS,
      steps: [step("monitoring", "done", false)],
      finish: {
        result: "finished",
        workflow_id: "wf1",
        workflow_url: "https://app.letterdrop.com/w1/workflows/wf1",
        workflows: "created"
      }
    })
  });
  const result = JSON.parse(
    await toolHandlers.finish_setup(
      client,
      toolSchemas.finish_setup.parse({ confirm: true, workspace_id: "w1" })
    )
  );
  assert.deepEqual(
    calls.map((call) => `${call.method} ${call.path}`),
    ["POST /api/v2/setup/finish"]
  );
  assert.deepEqual(calls[0].body, { confirm: true, workspace_id: "w1" });
  assert.equal(result.finish.workflows, "created");
  assert.throws(() => toolSchemas.finish_setup.parse({ confirm: "yes" }));
  // A yes with no workspace named is refused before the API is called.
  assert.throws(
    () => toolSchemas.finish_setup.parse({ confirm: true }),
    /workspace_id/
  );
  assert.throws(() =>
    toolSchemas.finish_setup.parse({ confirm: true, workspace_id: "" })
  );
  assert.ok(toolSchemas.finish_setup.parse({ workspace_id: "w1" }));
  assert.deepEqual(finishSetupInput.properties.workspace_id.type, "string");
});

test("a finish the API refuses turns nothing on and says why", async () => {
  const changed = fakeLetterbox({
    "POST /api/v2/setup/finish": apiError(
      409,
      "workspace_changed",
      "The active workspace is not the one the user agreed to. Nothing was turned on."
    )
  });
  await assert.rejects(
    toolHandlers.finish_setup(changed.client, {
      confirm: true,
      workspace_id: "w0"
    }),
    /not the one the user agreed to/
  );
  const notBuilt = fakeLetterbox({
    "POST /api/v2/setup/finish": apiError(
      502,
      "workflows_not_created",
      "The competitor workflows could not be built, so monitoring is still off."
    )
  });
  await assert.rejects(
    toolHandlers.finish_setup(notBuilt.client, {
      confirm: true,
      workspace_id: "w1"
    }),
    /monitoring is still off/
  );
});

test("create_crm_fields, set_customer_field and send_test_lead call their routes", async () => {
  const { client, calls } = fakeLetterbox({
    "POST /api/v2/setup/crm-fields": envelope({
      crm: "hubspot",
      requested: ["stage"],
      results: [{ object: "contact", name: "stage", status: "created" }],
      failed_count: 0
    }),
    "PUT /api/v2/setup/customer-field": envelope({ mode: "crm_field" }),
    "POST /api/v2/setup/test-lead": envelope({
      lead_destination: "webhook",
      delivered: true,
      http_status: 200,
      sample: { account_name: "Acme Corp" }
    })
  });
  const created = JSON.parse(
    await toolHandlers.create_crm_fields(
      client,
      toolSchemas.create_crm_fields.parse({ fields: ["stage"] })
    )
  );
  assert.equal(created.results[0].status, "created");
  assert.deepEqual(calls[0].body, { fields: ["stage"] });

  await toolHandlers.set_customer_field(
    client,
    toolSchemas.set_customer_field.parse({
      mode: "crm_field",
      crm: "hubspot",
      field_name: "lifecyclestage",
      values: ["customer"]
    })
  );
  assert.deepEqual(calls[1].body, {
    mode: "crm_field",
    crm: "hubspot",
    field_name: "lifecyclestage",
    values: ["customer"]
  });
  assert.throws(() => toolSchemas.set_customer_field.parse({}));
  // The user picks the fields: there is no create-them-all call.
  for (const args of [
    {},
    { fields: [] },
    { fields: [""] },
    { crm: "hubspot" }
  ]) {
    assert.throws(
      () => toolSchemas.create_crm_fields.parse(args),
      JSON.stringify(args)
    );
  }
  assert.deepEqual(
    tools.find((tool) => tool.name === "create_crm_fields").inputSchema
      .required,
    ["fields"]
  );

  const sent = JSON.parse(
    await toolHandlers.send_test_lead(
      client,
      toolSchemas.send_test_lead.parse({})
    )
  );
  assert.equal(sent.http_status, 200);
  assert.deepEqual(calls[2].body, {});
  assert.throws(() => toolSchemas.send_test_lead.parse({ url: "https://x" }));
});

test("the tools that reach outside Letterdrop say to ask the user first", () => {
  const descriptionOf = (toolName) =>
    tools.find((tool) => tool.name === toolName).description;
  assert.match(descriptionOf("finish_setup"), /only after the user said yes/);
  assert.match(descriptionOf("finish_setup"), /invitations to those people/);
  assert.match(descriptionOf("create_crm_fields"), /go-ahead/);
  assert.match(descriptionOf("create_crm_fields"), /let them choose/);
  assert.doesNotMatch(descriptionOf("create_crm_fields"), /Left out: every/);
  assert.match(descriptionOf("finish_setup"), /workspace_changed/);
  assert.doesNotMatch(
    descriptionOf("finish_setup"),
    /(?<!workflows_)not_created/
  );
  assert.match(descriptionOf("send_test_lead"), /placeholder_key/);
  assert.match(descriptionOf("send_test_lead"), /Wait two minutes/);
  assert.match(descriptionOf("get_setup_status"), /tracks_all_standard_roles/);
  assert.match(descriptionOf("update_setup"), /one call at a time/);
  assert.match(descriptionOf("set_customer_field"), /confirm with the user/);
  assert.match(descriptionOf("send_test_lead"), /Tell the user before calling/);
  assert.match(descriptionOf("update_setup"), /do not guess/);
  assert.match(descriptionOf("create_sign_in_link"), /do not guess/);
  assert.match(descriptionOf("create_sign_in_link"), /nowhere else/);
  assert.match(
    descriptionOf("create_sign_in_link"),
    /Never ask for a password or a token/
  );
  assert.match(descriptionOf("get_setup_status"), /sign_in_tool/);
});

test("clients are told how setup starts at initialize, after the four jobs", () => {
  assert.ok(SERVER_INSTRUCTIONS.startsWith(WHAT_TO_DO_SECTION));
  assert.match(SERVER_INSTRUCTIONS, /get_setup_status/);
  assert.match(SERVER_INSTRUCTIONS, /explicit yes before `finish_setup`/);
  assert.match(SERVER_INSTRUCTIONS, /which CRM fields to create/);
});

test("the playbook walks setup in order and no longer promises nothing leaves Letterdrop", () => {
  const setup = LETTERDROP_ORCHESTRATION_PLAYBOOK.slice(
    LETTERDROP_ORCHESTRATION_PLAYBOOK.indexOf("## Setting up a new workspace")
  );
  const order = [
    "get_setup_status",
    "needs_person: true",
    "create_sign_in_link",
    "update_knowledge_base_buyer_filters",
    "update_setup",
    "create_crm_fields",
    "finish_setup",
    "send_test_lead",
    "End with a summary"
  ].map((marker) => setup.indexOf(marker));
  assert.ok(
    order.every((position) => position >= 0),
    "a setup step is missing"
  );
  assert.deepEqual(
    order,
    [...order].sort((left, right) => left - right)
  );
  assert.match(setup, /Never ask for a password or a token/);
  assert.match(setup, /let the user choose which to create/);
  assert.match(setup, /`confirm: true` and the summary's `workspace_id`/);
  assert.match(setup, /every standard role is tracked/);
  assert.match(setup, /three kinds of row/);
  assert.doesNotMatch(
    LETTERDROP_ORCHESTRATION_PLAYBOOK,
    /cannot contact anyone on the workspace's behalf/
  );
  assert.match(
    LETTERDROP_ORCHESTRATION_PLAYBOOK,
    /cannot message the workspace's prospects/
  );
});
