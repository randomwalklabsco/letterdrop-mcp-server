/**
 * Query strings for the published Letterdrop API v2. A list filter goes out as
 * one pair per value (`account_priority=High&account_priority=Medium`), so
 * queries are ordered name/value pairs rather than an object.
 */

export type QueryPairs = Array<[string, string]>;

export function toQueryString(pairs: QueryPairs): string {
  const search = new URLSearchParams();
  pairs.forEach(([name, value]) => search.append(name, value));
  return search.toString();
}
