import assert from "node:assert/strict";
import test from "node:test";

import {
  MCP_RESOURCE_PATHS,
  SCOPES_SUPPORTED,
  SERVER_NAME,
  mcpResourcePath
} from "../dist/catalog.js";
import { LETTERDROP_ORCHESTRATION_PLAYBOOK } from "../dist/playbook.js";
import { filterToolsForScope } from "../dist/scope.js";
import { tools, toolHandlers, toolSchemas } from "../dist/tools/index.js";

/**
 * This server's listing says it is the published Letterdrop API v2 as tools,
 * and which of them write. These tests are that claim, written down.
 */

const EXPECTED_TOOL_NAMES = [
  "describe_fields",
  "find_accounts",
  "prioritize_accounts",
  "get_account_brief",
  "whats_changed",
  "get_roi_report",
  "export_audience",
  "update_account",
  "list_target_accounts",
  "add_target_accounts",
  "remove_target_accounts",
  "get_target_account_job_changes",
  "list_vendors",
  "get_knowledge_base_buyer_filters",
  "update_knowledge_base_buyer_filters",
  "get_knowledge_base_company_context",
  "update_knowledge_base_company_context",
  "get_activity_leads",
  "get_workflow",
  "get_workflow_lead_execution",
  "get_public_profile",
  "list_workspaces",
  "set_active_workspace",
  "ads_status",
  "ads_sync_audience",
  "ads_create_campaign",
  "ads_add_ad",
  "ads_update_campaign",
  "get_setup_status",
  "create_sign_in_link",
  "update_setup",
  "create_crm_fields",
  "set_customer_field",
  "finish_setup",
  "send_test_lead"
];

const WRITE_TOOL_NAMES = [
  "update_account",
  "add_target_accounts",
  "remove_target_accounts",
  "update_knowledge_base_buyer_filters",
  "update_knowledge_base_company_context",
  "set_active_workspace",
  "ads_sync_audience",
  "ads_create_campaign",
  "ads_add_ad",
  "ads_update_campaign",
  "create_sign_in_link",
  "update_setup",
  "create_crm_fields",
  "set_customer_field",
  "finish_setup",
  "send_test_lead"
];

const DESTRUCTIVE_TOOL_NAMES = [
  "update_account",
  "remove_target_accounts",
  "update_knowledge_base_buyer_filters",
  "update_knowledge_base_company_context",
  "ads_update_campaign",
  "update_setup",
  "set_customer_field",
  "finish_setup"
];

// The setup tools that read or write the customer's own Slack, CRM or
// webhook, or (finish_setup) start invitations to people at competitors.
const OPEN_WORLD_SETUP_TOOL_NAMES = [
  "get_setup_status",
  "create_crm_fields",
  "finish_setup",
  "send_test_lead"
];

const namesOf = (toolList) => toolList.map((tool) => tool.name);

test("the server offers exactly the listed tools", () => {
  // A tool appearing here is a change to what the listing says the connector
  // does, so it should fail this test before it reaches a reviewer.
  assert.deepEqual(namesOf(tools), EXPECTED_TOOL_NAMES);
});

test("the retired competitor table tools are gone", () => {
  for (const retired of [
    "get_competitor_monitoring_table",
    "get_competitor_monitoring_account_details"
  ]) {
    assert.equal(namesOf(tools).includes(retired), false, retired);
    assert.equal(toolHandlers[retired], undefined, retired);
  }
});

test("every tool has a handler and a schema", () => {
  for (const toolName of EXPECTED_TOOL_NAMES) {
    assert.equal(typeof toolHandlers[toolName], "function", toolName);
    assert.ok(toolSchemas[toolName], `${toolName} has no schema`);
  }
  assert.equal(Object.keys(toolHandlers).length, EXPECTED_TOOL_NAMES.length);
  assert.equal(Object.keys(toolSchemas).length, EXPECTED_TOOL_NAMES.length);
});

test("every tool carries a title and all four hints as booleans", () => {
  for (const tool of tools) {
    assert.ok(tool.title, `${tool.name} has no title`);
    assert.equal(tool.annotations.title, tool.title);
    for (const hint of [
      "readOnlyHint",
      "destructiveHint",
      "idempotentHint",
      "openWorldHint"
    ]) {
      assert.equal(
        typeof tool.annotations[hint],
        "boolean",
        `${tool.name} has no boolean ${hint}`
      );
    }
    assert.equal(
      tool.annotations.readOnlyHint && tool.annotations.destructiveHint,
      false,
      `${tool.name} is annotated read-only and destructive at once`
    );
  }
});

test("only get_public_profile, the ads tools and four setup tools reach outside the caller's workspace", () => {
  for (const tool of tools) {
    assert.equal(
      tool.annotations.openWorldHint,
      tool.name === "get_public_profile" ||
        tool.name.startsWith("ads_") ||
        OPEN_WORLD_SETUP_TOOL_NAMES.includes(tool.name),
      tool.name
    );
  }
});

// update_account is the exception: a repeated claim resets the claim date and
// logs it again.
const NON_IDEMPOTENT_TOOL_NAMES = [
  "update_account",
  // Each call creates another campaign or ad.
  "ads_create_campaign",
  "ads_add_ad",
  // Each call sends another sample lead.
  "send_test_lead"
];

test("every read is idempotent, and so is every write that repeats to no effect", () => {
  for (const tool of tools) {
    assert.equal(
      tool.annotations.idempotentHint,
      !NON_IDEMPOTENT_TOOL_NAMES.includes(tool.name),
      tool.name
    );
  }
});

test("the writes are the account actions, target accounts, Knowledge Base and workspace switch", () => {
  const writes = tools.filter((tool) => !tool.annotations.readOnlyHint);
  assert.deepEqual(namesOf(writes), WRITE_TOOL_NAMES);
});

test("only the writes that replace or remove stored data prompt before they run", () => {
  // Switching workspace or adding a target account replaces nothing, so they must not carry the hint that makes a client
  // confirm every call.
  const destructive = tools.filter((tool) => tool.annotations.destructiveHint);
  assert.deepEqual(namesOf(destructive), DESTRUCTIVE_TOOL_NAMES);
});

test("a read-only grant is offered every tool except the writes", () => {
  assert.deepEqual(
    namesOf(filterToolsForScope(tools, "mcp.read")),
    EXPECTED_TOOL_NAMES.filter(
      (toolName) => !WRITE_TOOL_NAMES.includes(toolName)
    )
  );
});

test("every tool's input schema is a plain JSON Schema object", () => {
  // registerTool takes it as-is on the SSE path, and tools/list publishes it.
  for (const tool of tools) {
    assert.equal(tool.inputSchema.type, "object", tool.name);
    assert.equal(typeof tool.inputSchema.properties, "object", tool.name);
  }
});

test("the playbook names only tools this server registers", () => {
  const namedTools = new Set(
    LETTERDROP_ORCHESTRATION_PLAYBOOK.match(
      /\b(?:get|list|update|set|create|add|remove|delete|send|estimate|activate|decide|find|finish|prioritize|describe|export|whats)_[a-z_]+\b/g
    ) || []
  );
  for (const toolName of namedTools) {
    assert.ok(
      EXPECTED_TOOL_NAMES.includes(toolName),
      `the playbook points at ${toolName}, which this server does not register`
    );
  }
});

test("the catalog publishes only the neutral channel vocabulary", () => {
  const surface = JSON.stringify({
    tools,
    playbook: LETTERDROP_ORCHESTRATION_PLAYBOOK
  });

  for (const word of surface.match(/recommendedChannels\.[A-Za-z]+/g) || []) {
    assert.ok(
      ["socialNetwork", "email", "call"].includes(word.split(".")[1]),
      `${word} is outside the published channel vocabulary`
    );
  }
});

test("the server publishes its own name and both scopes", () => {
  assert.equal(SERVER_NAME, "letterdrop-mcp-server");
  assert.deepEqual(SCOPES_SUPPORTED, ["mcp.read", "mcp.write"]);
});

test("the auth challenge names the URL the request arrived on", () => {
  // (express baseUrl, express path) -> resource path
  assert.equal(mcpResourcePath("", "/"), "");
  assert.equal(mcpResourcePath("", "/mcp"), "/mcp");
  assert.equal(mcpResourcePath(undefined, undefined), "");
  assert.equal(mcpResourcePath("", undefined), "");
});

test("every challenge path has a protected-resource document behind it", () => {
  // A challenge path outside the registered set points at a 404 and strands
  // the client mid-OAuth.
  const registered = new Set(MCP_RESOURCE_PATHS);
  for (const path of ["/", "/mcp"]) {
    assert.ok(
      registered.has(mcpResourcePath("", path)),
      `no metadata document for ${path}`
    );
  }
});

// Every client must be told the four jobs the data is for, at initialize
// (instructions) and at the top of the playbook.
test("the playbook opens with the four jobs and forbids a home-made score", async () => {
  const { WHAT_TO_DO_SECTION } = await import("../dist/playbook.js");
  const coreRules = LETTERDROP_ORCHESTRATION_PLAYBOOK.indexOf("## Core rules");
  const jobs = LETTERDROP_ORCHESTRATION_PLAYBOOK.indexOf(WHAT_TO_DO_SECTION);
  assert.ok(jobs > 0 && jobs < coreRules, "the four jobs come first");
  for (const job of [
    /Reach out now[\s\S]*prioritize_accounts[\s\S]*preset: "sell_now"/,
    /Market to[\s\S]*prioritize_accounts[\s\S]*goal: "nurture"/,
    /Alert the AE[\s\S]*preset: "competitive_deals"[\s\S]*crm_latest_opp_owner_email/,
    /Alert the CSM[\s\S]*crm_is_customer: true[\s\S]*crm_account_owner_email[\s\S]*last 90 days/,
    /contact_fit/,
    /do not build a scoring model/,
    /Do not re-weight it/
  ]) {
    assert.match(WHAT_TO_DO_SECTION, job);
  }
});

test("every argument the four jobs name exists on the tool they name", () => {
  const propertiesOf = (toolName) =>
    Object.keys(
      tools.find((tool) => tool.name === toolName).inputSchema.properties
    );
  for (const argument of ["goal"]) {
    assert.ok(propertiesOf("prioritize_accounts").includes(argument), argument);
  }
  for (const argument of [
    "preset",
    "sort",
    "filter",
    "fields",
    "crm_is_customer"
  ]) {
    assert.ok(propertiesOf("find_accounts").includes(argument), argument);
  }
  // The presets the jobs name are ones find_accounts accepts.
  const presets = tools.find((tool) => tool.name === "find_accounts")
    .inputSchema.properties.preset.enum;
  for (const preset of ["sell_now", "competitive_deals", "customers_at_risk"]) {
    assert.ok(presets.includes(preset), preset);
  }
});
