import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import { readOnlyToolNames, tools } from "../dist/tools/index.js";

/**
 * The README's Tools table is what reviewers and users read to learn what this
 * server can do, so it has to list exactly the tools the server serves, with
 * the right access. A tool added, removed or renamed without a README change
 * fails here.
 */

const readme = readFileSync(new URL("../README.md", import.meta.url), "utf8");

function readmeToolRows() {
  const section = readme.slice(
    readme.indexOf("## Tools"),
    readme.indexOf("\n## ", readme.indexOf("## Tools") + 1)
  );
  const rows = new Map();
  for (const line of section.split("\n")) {
    const match = line.match(/^\|\s*`([a-z_]+)`\s*\|\s*(read|write)\s*\|/);
    if (match) rows.set(match[1], match[2]);
  }
  return rows;
}

test("README Tools table lists exactly the served tools", () => {
  const listed = [...readmeToolRows().keys()].sort();
  const served = tools.map((tool) => tool.name).sort();
  assert.deepEqual(listed, served);
});

test("README Tools table gives each tool its real access", () => {
  for (const [name, access] of readmeToolRows()) {
    const expected = readOnlyToolNames.has(name) ? "read" : "write";
    assert.equal(access, expected, `${name} is ${expected} in the server`);
  }
});

test("README scope list names every write tool", () => {
  const scopeLine = readme
    .split("\n")
    .find((line) => line.startsWith("- `mcp.write`"));
  assert.ok(scopeLine, "README has an mcp.write scope line");
  for (const tool of tools) {
    if (readOnlyToolNames.has(tool.name)) continue;
    assert.ok(scopeLine.includes(`\`${tool.name}\``), `${tool.name} missing`);
  }
});
