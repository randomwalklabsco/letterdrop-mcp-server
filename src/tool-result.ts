/**
 * How a tool call's outcome is returned to the client.
 *
 * A failed call is a tool result with `isError: true`, not a JSON-RPC error,
 * so the model can read what went wrong and act on it. When the Letterdrop API
 * refused the access token (expired or revoked), the result also carries an
 * `mcp/www_authenticate` challenge in `_meta`: a client that understands it
 * (ChatGPT does) starts the OAuth flow again instead of showing the user a
 * dead tool.
 */

import { isUnauthorizedError } from "./client/letterbox-client.js";

export const INVALID_TOKEN_DESCRIPTION =
  "The access token expired or was revoked. Sign in to Letterdrop again.";

const RECONNECT_TEXT =
  "Letterdrop could not authorize this request: the access token for this sign-in expired or was revoked. Ask the user to sign in to Letterdrop again, then retry.";

/** The WWW-Authenticate challenge for a refused token, RFC 6750 §3. */
export function invalidTokenChallenge(resourceMetadataUrl: string): string {
  return `Bearer resource_metadata="${resourceMetadataUrl}", error="invalid_token", error_description="${INVALID_TOKEN_DESCRIPTION}"`;
}

export interface ToolCallResult {
  [key: string]: unknown;
  content: Array<{ type: "text"; text: string }>;
  isError?: boolean;
  _meta?: Record<string, unknown>;
}

export function toToolSuccessResult(text: string): ToolCallResult {
  return { content: [{ type: "text", text }] };
}

/**
 * A failed tool call as a result. `resourceMetadataUrl` is the RFC 9728
 * document for the path the request came in on.
 */
export function toToolErrorResult(
  error: unknown,
  resourceMetadataUrl: string
): ToolCallResult {
  if (isUnauthorizedError(error)) {
    return {
      isError: true,
      content: [{ type: "text", text: RECONNECT_TEXT }],
      _meta: {
        "mcp/www_authenticate": [invalidTokenChallenge(resourceMetadataUrl)]
      }
    };
  }
  const errorMessage =
    error instanceof Error ? error.message : "Unknown error occurred";
  return {
    isError: true,
    content: [{ type: "text", text: `Error: ${errorMessage}` }]
  };
}
