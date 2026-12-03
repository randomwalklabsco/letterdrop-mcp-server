// A LetterboxClient whose requests are answered in-process. Every request is
// recorded with its method, path, query and body, so a test can assert both
// what a tool returned and exactly which API calls it made.
import { AxiosError } from "axios";

import { LetterboxClient } from "../dist/client/letterbox-client.js";

/**
 * `routes` maps "METHOD /path" (no query string) to either a response body
 * (sent with 200) or a function (request) => ({ status, body, headers }).
 * An unmatched request answers 404 not_found.
 */
export function fakeLetterbox(routes = {}) {
  const calls = [];
  const adapter = async (config) => {
    const url = new URL(config.url, "http://letterbox.test");
    const method = String(config.method || "get").toUpperCase();
    const body =
      typeof config.data === "string" && config.data
        ? JSON.parse(config.data)
        : config.data;
    const request = {
      method,
      path: decodeURIComponent(url.pathname),
      query: [...url.searchParams.entries()],
      body
    };
    calls.push(request);
    const route = routes[`${method} ${request.path}`];
    const answer =
      typeof route === "function"
        ? await route(request)
        : route === undefined
          ? {
              status: 404,
              body: { error: { code: "not_found", message: "Not found" } }
            }
          : { status: 200, body: route };
    const response = {
      data: answer.body,
      status: answer.status || 200,
      statusText: String(answer.status || 200),
      headers: answer.headers || {},
      config,
      request: {}
    };
    if (response.status >= 400) {
      throw new AxiosError(
        `Request failed with status code ${response.status}`,
        AxiosError.ERR_BAD_REQUEST,
        config,
        {},
        response
      );
    }
    return response;
  };
  const client = new LetterboxClient({
    apiUrl: "http://letterbox.test",
    accessToken: "test-token",
    adapter
  });
  return { client, calls };
}

/** The v2 envelope around `data`. */
export const envelope = (data, extra = {}) => ({
  data,
  meta: { api_version: "2", data_as_of: "2026-12-01T00:00:00.000Z" },
  ...extra
});

/** The query parameters of a recorded call, as an object of value lists. */
export function queryOf(call) {
  const query = {};
  for (const [name, value] of call.query) {
    (query[name] = query[name] || []).push(value);
  }
  return query;
}
