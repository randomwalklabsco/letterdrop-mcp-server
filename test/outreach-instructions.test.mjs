import assert from "node:assert/strict";
import test from "node:test";

import { SERVER_INSTRUCTIONS } from "../dist/catalog.js";
import { OUTREACH_INSTRUCTION_FILES } from "../dist/outreach-instructions.generated.js";
import {
  GetOutreachInstructionsSchema,
  OUTREACH_TOPICS,
  getOutreachInstructionsTool,
  handleGetOutreachInstructions
} from "../dist/tools/outreach-instructions.js";
import { tools } from "../dist/tools/index.js";

/**
 * get_outreach_instructions hands the letterdrop-outreach skills to any
 * assistant. These tests hold it to: every topic returns its own text, every
 * pointer the text makes resolves to a topic, and nothing from the extended
 * server's sending tools leaks into a read-only connector.
 */

const call = (topic) => handleGetOutreachInstructions(undefined, { topic });

test("the two starting topics return the LinkedIn and email instructions", async () => {
  const linkedin = await call("linkedin_outreach");
  const email = await call("email_outreach");
  assert.match(linkedin, /name: linkedin-outreach/);
  assert.match(email, /name: email-outreach/);
  assert.notEqual(linkedin, email);
});

test("every topic returns its own file after the how-to-read note", async () => {
  for (const topic of OUTREACH_TOPICS) {
    const text = await call(topic);
    const file = OUTREACH_INSTRUCTION_FILES[topic];
    assert.ok(file.length > 500, `${topic} is suspiciously short`);
    assert.ok(text.endsWith(file), `${topic} does not return its own file`);
    assert.match(text, /^These are the Letterdrop Outreach instructions/);
  }
});

test("every topic the note points to exists, and every topic is pointed to", async () => {
  const note = (await call("linkedin_outreach")).split("\n---\n")[0];
  const named = [...note.matchAll(/"([a-z_]+)"/g)].map((match) => match[1]);
  for (const topic of named) {
    assert.ok(OUTREACH_TOPICS.includes(topic), `note names unknown ${topic}`);
  }
  for (const topic of OUTREACH_TOPICS) {
    assert.ok(named.includes(topic), `note never points to ${topic}`);
  }
});

test("an unknown or missing topic is refused", () => {
  assert.equal(
    GetOutreachInstructionsSchema.safeParse({ topic: "send_dms" }).success,
    false
  );
  assert.equal(GetOutreachInstructionsSchema.safeParse({}).success, false);
});

test("the published schema offers exactly the bundled topics", () => {
  assert.deepEqual(
    getOutreachInstructionsTool.inputSchema.properties.topic.enum,
    Object.keys(OUTREACH_INSTRUCTION_FILES)
  );
});

test("the instructions never point at the extended server or its sending tools", () => {
  const all = Object.values(OUTREACH_INSTRUCTION_FILES).join("\n");
  for (const banned of [
    /mcp-extended/,
    /social_network_send/,
    /queue_for_approval/,
    /scrap/i
  ]) {
    assert.doesNotMatch(all, banned);
  }
});

test("the connect-time note names only registered tools and the start topics", () => {
  const registered = new Set(tools.map((tool) => tool.name));
  for (const toolName of SERVER_INSTRUCTIONS.match(/\b[a-z]+_[a-z_]+\b/g) ||
    []) {
    if (OUTREACH_TOPICS.includes(toolName)) continue;
    assert.ok(registered.has(toolName), `note names unregistered ${toolName}`);
  }
  assert.match(SERVER_INSTRUCTIONS, /"linkedin_outreach"/);
  assert.match(SERVER_INSTRUCTIONS, /"email_outreach"/);
});
