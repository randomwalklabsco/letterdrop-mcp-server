// What the server prints for each request. A webhook URL's path and query are
// usually the hook's secret, so the log keeps the host and nothing else.
import assert from "node:assert/strict";
import test from "node:test";

import { rpcLogPayload } from "../dist/rpc-log.js";

test("a webhook URL is logged by host only, and the request is not changed", () => {
  const request = {
    method: "tools/call",
    id: 7,
    params: {
      name: "update_setup",
      arguments: {
        lead_destination: "webhook",
        webhook_url: "https://hooks.zapier.com/hooks/catch/1/s3cr3t?key=abc"
      }
    }
  };
  const logged = rpcLogPayload(request);
  assert.deepEqual(logged, {
    method: "tools/call",
    id: 7,
    params: {
      name: "update_setup",
      arguments: {
        lead_destination: "webhook",
        webhook_url: "hooks.zapier.com (not logged)"
      }
    }
  });
  assert.equal(
    request.params.arguments.webhook_url,
    "https://hooks.zapier.com/hooks/catch/1/s3cr3t?key=abc"
  );
});

test("a webhook value that is not a URL is not logged at all", () => {
  for (const value of ["s3cr3t-not-a-url", "", 42, null, ["https://a.b/c"]]) {
    const logged = rpcLogPayload({
      method: "tools/call",
      id: 1,
      params: { name: "update_setup", arguments: { webhook_url: value } }
    });
    assert.equal(
      logged.params.arguments.webhook_url,
      "(not logged)",
      JSON.stringify(value)
    );
  }
});

test("every other request is logged as it was sent", () => {
  for (const request of [
    { method: "tools/list", id: 1, params: undefined },
    { method: "initialize", id: 2, params: { capabilities: {} } },
    {
      method: "tools/call",
      id: 3,
      params: { name: "find_accounts", arguments: { preset: "sell_now" } }
    },
    { method: "tools/call", id: 4, params: { name: "list_workspaces" } }
  ]) {
    assert.deepEqual(rpcLogPayload(request), request);
  }
});
