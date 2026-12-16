/**
 * Server identity and OAuth resource paths.
 *
 * This server offers one fixed catalog, the published Letterdrop API v2: the
 * competitor accounts tools (prioritize, find, brief, what changed, ROI,
 * export, claim/dismiss), target accounts and their job changes, vendors in
 * your category, the Knowledge Base, activity toward the workspace's own
 * team, a workflow and one person's run through it, anyone's public profile
 * and recent content, the workspace list and switch, and workspace setup
 * (the app's setup wizard, over the /api/v2/setup* routes).
 * Nothing on it messages a customer's prospects or arms an outreach sequence.
 * Finishing setup turns monitoring on, which, as in the app, starts
 * invitations on the professional network to the tracked people at
 * competitors; it needs confirm: true, sent only after the user said yes.
 */

import { MCP_SCOPE_READ, MCP_SCOPE_WRITE } from "./scope.js";

export const SERVER_NAME = "letterdrop-mcp-server";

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
