import { AsyncLocalStorage } from "node:async_hooks";
import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import type { IncomingHttpHeaders } from "node:http";

/**
 * Tells the Letterdrop API which address a request came from. A workspace can
 * restrict MCP connections to an IP allowlist, and without this the API only
 * sees this server's own address.
 *
 * The value is signed with MCP_INTERNAL_CLIENT_IP_SECRET, shared with the API, so
 * nobody else can claim an address. Without the secret nothing is sent.
 *
 * To enable it, add MCP_INTERNAL_CLIENT_IP_SECRET to this service's Cloud Run
 * env vars, with the same value as on the API. Until then, a workspace that
 * restricts MCP connections by IP refuses every request from this server.
 */
export const CLIENT_IP_HEADER = "X-Letterdrop-Client-Ip";

const clientIp = new AsyncLocalStorage<string>();

/**
 * The address that connected to Google's front end, which appends it as the
 * last X-Forwarded-For entry. Earlier entries are whatever the caller sent.
 */
export function getConnectingIp(
  headers: IncomingHttpHeaders,
  socketAddress = ""
): string {
  const forwarded = String(headers["x-forwarded-for"] || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const ip = (forwarded.pop() || socketAddress).replace(
    /^::ffff:(?=\d+\.)/i,
    ""
  );
  return isIP(ip) ? ip : "";
}

/** Runs `callback` with `ip` as the caller of every API request it makes. */
export function runWithClientIp<T>(ip: string, callback: () => T): T {
  return clientIp.run(ip, callback);
}

/** The signed header for the current request, or none outside of one. */
export function clientIpHeaders(now = Date.now()): Record<string, string> {
  const ip = clientIp.getStore();
  const secret = process.env.MCP_INTERNAL_CLIENT_IP_SECRET;
  if (!ip || !secret) {
    return {};
  }
  const signature = createHmac("sha256", secret)
    .update(`${now}.${ip}`)
    .digest("hex");
  return { [CLIENT_IP_HEADER]: `${now}.${ip}.${signature}` };
}
