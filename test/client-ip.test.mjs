import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import http from "node:http";
import test from "node:test";

import { LetterboxClient } from "../dist/client/letterbox-client.js";
import {
  clientIpHeaders,
  getConnectingIp,
  runWithClientIp
} from "../dist/client-ip.js";

test("reads the last X-Forwarded-For entry, not one the caller wrote", () => {
  assert.equal(
    getConnectingIp({ "x-forwarded-for": "198.51.100.7, 203.0.113.5" }),
    "203.0.113.5"
  );
  assert.equal(getConnectingIp({}, "::ffff:127.0.0.1"), "127.0.0.1");
  assert.equal(getConnectingIp({ "x-forwarded-for": "junk" }), "");
});

test("API requests carry the signed address of the request behind them", async (t) => {
  process.env.MCP_INTERNAL_CLIENT_IP_SECRET = "s3cret";
  t.after(() => delete process.env.MCP_INTERNAL_CLIENT_IP_SECRET);
  const seen = [];
  const api = http.createServer((req, res) => {
    seen.push(req.headers["x-letterdrop-client-ip"]);
    res.setHeader("content-type", "application/json");
    res.end("{}");
  });
  await new Promise((resolve) => api.listen(0, "127.0.0.1", resolve));
  t.after(() => api.close());

  const { client } = new LetterboxClient({
    apiUrl: `http://127.0.0.1:${api.address().port}`,
    accessToken: "token"
  });
  await runWithClientIp("203.0.113.5", async () => {
    await new Promise((resolve) => setTimeout(resolve, 1));
    await client.get("/x");
  });
  await client.get("/x");

  const [, sentAt, ip, signature] = /^(\d{13})\.(.+)\.([0-9a-f]{64})$/.exec(
    seen[0]
  );
  assert.equal(ip, "203.0.113.5");
  assert.equal(
    signature,
    createHmac("sha256", "s3cret").update(`${sentAt}.${ip}`).digest("hex")
  );
  assert.equal(seen[1], undefined);
});

test("sends nothing without the shared secret", () => {
  delete process.env.MCP_INTERNAL_CLIENT_IP_SECRET;
  assert.deepEqual(runWithClientIp("203.0.113.5", clientIpHeaders), {});
});
