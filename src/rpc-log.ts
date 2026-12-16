/**
 * What the server logs for one JSON-RPC request: the method, the id and the
 * params as sent, except a tool's `webhook_url`. A hook address at Clay,
 * Zapier or the customer's own system usually carries its secret in the path
 * or the query, so only the host is logged.
 */

type RpcRequestParts = { method?: unknown; id?: unknown; params?: unknown };

const NOT_LOGGED = "(not logged)";

function hostOnly(url: string): string {
  try {
    const { host } = new URL(url);
    return host ? `${host} ${NOT_LOGGED}` : NOT_LOGGED;
  } catch {
    return NOT_LOGGED;
  }
}

export function rpcLogPayload({
  method,
  id,
  params
}: RpcRequestParts): RpcRequestParts {
  const toolArguments = (params as { arguments?: Record<string, unknown> })
    ?.arguments;
  if (!toolArguments || toolArguments.webhook_url === undefined) {
    return { method, id, params };
  }
  return {
    method,
    id,
    params: {
      ...(params as Record<string, unknown>),
      arguments: {
        ...toolArguments,
        webhook_url:
          typeof toolArguments.webhook_url === "string"
            ? hostOnly(toolArguments.webhook_url)
            : NOT_LOGGED
      }
    }
  };
}
