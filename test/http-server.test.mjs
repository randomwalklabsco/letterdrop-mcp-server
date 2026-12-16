// The HTTP surface a ChatGPT or Claude connector sees: domain verification,
// OAuth metadata, the catalog, and what a tool call returns when the API
// refuses the token. Runs the built server against an in-process stand-in for
// the Letterdrop API that answers every request 401.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import http from "node:http";
import net from "node:net";
import { after, before, test } from "node:test";

import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { SSEClientTransport } from "@modelcontextprotocol/sdk/client/sse.js";

import { SERVER_INSTRUCTIONS } from "../dist/playbook.js";

const PUBLIC_ORIGIN = "https://mcp.example.com";
const CHALLENGE_TOKEN = "challenge-token-123";

async function freePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const { port } = server.address();
      server.close(() => resolve(port));
    });
  });
}

async function startMcpServer(env) {
  const port = await freePort();
  const child = spawn(process.execPath, ["dist/index.js"], {
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "test",
      PORT: String(port),
      MCP_PUBLIC_URL: PUBLIC_ORIGIN,
      ...env
    },
    stdio: ["ignore", "pipe", "pipe"]
  });
  // Everything the server prints, for the test of what it logs.
  const logs = [];
  child.stdout.on("data", (chunk) => logs.push(String(chunk)));
  child.stderr.on("data", (chunk) => logs.push(String(chunk)));
  await new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("server did not start")),
      10000
    );
    child.stdout.on("data", (chunk) => {
      if (String(chunk).includes("running on port")) {
        clearTimeout(timer);
        resolve();
      }
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited with ${code}`));
    });
  });
  return { child, baseUrl: `http://127.0.0.1:${port}`, logs };
}

let refusingApi;
let refusingApiUrl;
let withChallenge;
let withoutChallenge;

before(async () => {
  refusingApi = http.createServer((_request, response) => {
    response.writeHead(401, { "Content-Type": "application/json" });
    response.end(
      JSON.stringify({
        error: { code: "unauthorized", message: "Token expired" }
      })
    );
  });
  await new Promise((resolve) => refusingApi.listen(0, "127.0.0.1", resolve));
  refusingApiUrl = `http://127.0.0.1:${refusingApi.address().port}`;
  withChallenge = await startMcpServer({
    LETTERBOX_API_URL: refusingApiUrl,
    OPENAI_APPS_CHALLENGE_TOKEN: `  ${CHALLENGE_TOKEN}\n`
  });
  withoutChallenge = await startMcpServer({
    LETTERBOX_API_URL: refusingApiUrl
  });
});

after(() => {
  withChallenge?.child.kill();
  withoutChallenge?.child.kill();
  refusingApi?.close();
});

const rpc = (baseUrl, path, body, token = "expired-token") =>
  fetch(`${baseUrl}${path}`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${token}`
    },
    body: JSON.stringify(body)
  });

test("the OpenAI Apps challenge serves the configured token as plain text", async () => {
  const response = await fetch(
    `${withChallenge.baseUrl}/.well-known/openai-apps-challenge`
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type"), /^text\/plain/);
  assert.equal(await response.text(), CHALLENGE_TOKEN);
});

test("the OpenAI Apps challenge is a 404 when no token is configured", async () => {
  const response = await fetch(
    `${withoutChallenge.baseUrl}/.well-known/openai-apps-challenge`
  );
  assert.equal(response.status, 404);
});

test("both authorization-server documents say the response carries iss", async () => {
  for (const path of [
    "/.well-known/oauth-authorization-server",
    "/.well-known/openid-configuration"
  ]) {
    const document = await (
      await fetch(`${withChallenge.baseUrl}${path}`)
    ).json();
    assert.equal(
      document.authorization_response_iss_parameter_supported,
      true,
      path
    );
    assert.deepEqual(document.code_challenge_methods_supported, ["S256"]);
  }
});

test("tools/list publishes every tool with its title and four hints", async () => {
  const response = await rpc(withChallenge.baseUrl, "/mcp", {
    jsonrpc: "2.0",
    id: 1,
    method: "tools/list"
  });
  const { result } = await response.json();
  assert.equal(result.tools.length, 34);
  for (const tool of result.tools) {
    assert.ok(tool.title, tool.name);
    for (const hint of [
      "readOnlyHint",
      "destructiveHint",
      "idempotentHint",
      "openWorldHint"
    ]) {
      assert.equal(typeof tool.annotations[hint], "boolean", tool.name);
    }
  }
});

test("initialize tells the client the four jobs and how setup starts", async () => {
  const response = await rpc(withChallenge.baseUrl, "/mcp", {
    jsonrpc: "2.0",
    id: 5,
    method: "initialize",
    params: { protocolVersion: "2024-11-05", capabilities: {} }
  });
  const { result } = await response.json();
  assert.equal(result.instructions, SERVER_INSTRUCTIONS);
  assert.match(result.instructions, /get_setup_status/);
});

test("the request log keeps a webhook URL by host only", async () => {
  const secretPath = "/hooks/catch/123456/s3cr3t-token";
  await rpc(withChallenge.baseUrl, "/mcp", {
    jsonrpc: "2.0",
    id: 6,
    method: "tools/call",
    params: {
      name: "update_setup",
      arguments: {
        lead_destination: "webhook",
        webhook_url: `https://hooks.example.com${secretPath}?key=abc123`
      }
    }
  });
  const printed = withChallenge.logs.join("");
  assert.match(printed, /"name": "update_setup"/);
  assert.match(printed, /hooks\.example\.com \(not logged\)/);
  assert.ok(!printed.includes("s3cr3t-token"), "the hook path was logged");
  assert.ok(!printed.includes("abc123"), "the hook query was logged");
});

test("a tool call the API refuses as unauthorized asks the client to reconnect", async () => {
  for (const [path, resourcePath] of [
    ["/mcp", "/mcp"],
    ["/", ""]
  ]) {
    const response = await rpc(withChallenge.baseUrl, path, {
      jsonrpc: "2.0",
      id: 2,
      method: "tools/call",
      params: { name: "get_knowledge_base_company_context", arguments: {} }
    });
    assert.equal(response.status, 200);
    const { result, error } = await response.json();
    assert.equal(error, undefined);
    assert.equal(result.isError, true);
    assert.match(result.content[0].text, /sign in to Letterdrop again/i);
    assert.deepEqual(result._meta["mcp/www_authenticate"], [
      `Bearer resource_metadata="${PUBLIC_ORIGIN}/.well-known/oauth-protected-resource${resourcePath}", error="invalid_token", error_description="The access token expired or was revoked. Sign in to Letterdrop again."`
    ]);
  }
});

test("a call without any token still gets the HTTP 401 challenge", async () => {
  const response = await fetch(`${withChallenge.baseUrl}/mcp`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 3,
      method: "tools/call",
      params: { name: "list_workspaces", arguments: {} }
    })
  });
  assert.equal(response.status, 401);
  assert.match(
    response.headers.get("www-authenticate"),
    /resource_metadata="https:\/\/mcp\.example\.com\/\.well-known\/oauth-protected-resource\/mcp"/
  );
});

test("the SSE transport lists the same catalog and calls tools the same way", async () => {
  const headers = { Authorization: "Bearer expired-token" };
  const transport = new SSEClientTransport(
    new URL(`${withChallenge.baseUrl}/mcp`),
    {
      eventSourceInit: {
        fetch: (url, init) =>
          fetch(url, { ...init, headers: { ...init?.headers, ...headers } })
      },
      requestInit: { headers }
    }
  );
  const client = new Client({ name: "sse-test", version: "1.0.0" });
  await client.connect(transport);
  try {
    const listed = await client.listTools();
    const overHttp = await (
      await rpc(withChallenge.baseUrl, "/mcp", {
        jsonrpc: "2.0",
        id: 4,
        method: "tools/list"
      })
    ).json();
    assert.deepEqual(listed.tools, overHttp.result.tools);

    const result = await client.callTool({
      name: "list_workspaces",
      arguments: {}
    });
    assert.equal(result.isError, true);
    assert.deepEqual(result._meta["mcp/www_authenticate"], [
      `Bearer resource_metadata="${PUBLIC_ORIGIN}/.well-known/oauth-protected-resource/mcp", error="invalid_token", error_description="The access token expired or was revoked. Sign in to Letterdrop again."`
    ]);
  } finally {
    await client.close();
  }
});
