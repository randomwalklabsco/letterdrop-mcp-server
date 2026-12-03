/**
 * Server identity and OAuth resource paths.
 *
 * This server offers one fixed catalog — the competitor monitoring table, its
 * per-account drill-down, the buyer-filter definition, and the workspace list
 * and switch, and the outreach instructions.
 * Nothing on it can contact anyone on a customer's behalf, or arm a sequence
 * that would. The outreach instructions are text for the assistant; anything
 * they lead to is sent by the user's own tools, after the user approves it.
 */

import { MCP_SCOPE_READ, MCP_SCOPE_WRITE } from "./scope.js";

export const SERVER_NAME = "letterdrop-mcp-server";

/**
 * Sent at connect time. Clients that read it learn where outreach
 * instructions live; the rest find the tool by its description.
 */
export const SERVER_INSTRUCTIONS =
  'Letterdrop finds companies and people worth contacting now. When the user asks to set up or run LinkedIn or email outreach on their Letterdrop leads, call get_outreach_instructions with topic "linkedin_outreach" or "email_outreach" first and follow what it returns.';

export const SCOPES_SUPPORTED = [MCP_SCOPE_READ, MCP_SCOPE_WRITE];

/**
 * The paths a client may connect on. Each gets its own RFC 9728
 * protected-resource document, because a client validates that `resource`
 * byte-matches the URL it was pointed at.
 */
export const MCP_RESOURCE_PATHS = ["", "/mcp"];

/**
 * The RFC 9728 resource path for the URL a request actually arrived on.
 *
 * `baseUrl` is the Express mount and `path` the remainder, with "/" meaning the
 * root. Together they reproduce exactly the registered paths: "" and "/mcp".
 */
export function mcpResourcePath(
  baseUrl: string | undefined,
  path: string | undefined
): string {
  const mount = baseUrl || "";
  const rest = !path || path === "/" ? "" : path;
  return `${mount}${rest}`;
}
