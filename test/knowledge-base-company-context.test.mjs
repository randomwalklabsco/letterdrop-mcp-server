import assert from "node:assert/strict";
import test from "node:test";

import {
  GetKnowledgeBaseCompanyContextSchema,
  handleGetKnowledgeBaseCompanyContext
} from "../dist/tools/knowledge-base-company-context-get.js";
import { readOnlyToolNames } from "../dist/tools/index.js";

const clientReturning = (data) => ({
  getKnowledgeBaseCompanyContext: async () => data
});

test("returns the company description and who-we-sell-to text", async () => {
  const result = JSON.parse(
    await handleGetKnowledgeBaseCompanyContext(
      clientReturning({
        company_description: "  Acme makes payroll software.  ",
        who_we_sell_to: "HR leaders at 200-2000 person companies"
      }),
      {}
    )
  );
  assert.deepEqual(result, {
    company_description: "Acme makes payroll software.",
    who_we_sell_to: "HR leaders at 200-2000 person companies"
  });
});

test("an empty Knowledge Base says to draft from the website, not to ask the user", async () => {
  const result = JSON.parse(
    await handleGetKnowledgeBaseCompanyContext(
      clientReturning({ company_description: "", who_we_sell_to: " " }),
      {}
    )
  );
  assert.equal(result.company_description, "");
  assert.match(result.note, /website/);
});

test("a filled Knowledge Base carries no note", async () => {
  const result = JSON.parse(
    await handleGetKnowledgeBaseCompanyContext(
      clientReturning({ company_description: "Acme", who_we_sell_to: "" }),
      {}
    )
  );
  assert.equal(result.note, undefined);
});

test("it takes no arguments and is offered to read-only grants", () => {
  assert.throws(() =>
    GetKnowledgeBaseCompanyContextSchema.parse({ workspace: "x" })
  );
  assert.ok(readOnlyToolNames.has("get_knowledge_base_company_context"));
});

test("an API failure is reported with what was being fetched", async () => {
  await assert.rejects(
    handleGetKnowledgeBaseCompanyContext(
      {
        getKnowledgeBaseCompanyContext: async () => {
          throw new Error("403");
        }
      },
      {}
    ),
    /company context: 403/
  );
});
