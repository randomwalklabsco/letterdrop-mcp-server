/**
 * export_audience — a domain or company page list as a CSV link, built on
 * the server so the rows never enter the context.
 *
 * format=contacts is refused for now: the CSV behind the link is written by
 * letterbox, which does not yet drop consumer mailboxes from it, so only the
 * preview here could be filtered. It comes back once letterbox filters the
 * file to business contact details.
 */
import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import {
  V2FilterShape,
  V2_FILTER_JSON_SCHEMA,
  V2_PRESETS,
  toV2FilterPairs,
  type Row
} from "../client/competitor-v2-tasks.js";
import { publishedColumnName } from "../client/business-contact.js";
import { toToolOutput } from "./competitor-tasks-shared.js";

const FORMATS = ["domains", "company_page_urls"] as const;

export const CONTACT_EXPORT_UNAVAILABLE =
  "format=contacts is not available yet: a contact export will return once it can be limited to business email addresses on the server. Use format=domains or company_page_urls for an audience, or get_account_brief for the people at one account.";

export const ExportAudienceSchema = z.object({
  // "contacts" is accepted only to answer it with CONTACT_EXPORT_UNAVAILABLE.
  format: z.enum([...FORMATS, "contacts"]).optional(),
  max_rows: z.number().int().min(1).max(10000).optional(),
  preset: z.enum(V2_PRESETS).optional(),
  ...V2FilterShape
});

export type ExportAudienceInput = z.infer<typeof ExportAudienceSchema>;

export async function handleExportAudience(
  client: LetterboxClient,
  args: ExportAudienceInput
): Promise<string> {
  if (args.format === "contacts") {
    throw new Error(CONTACT_EXPORT_UNAVAILABLE);
  }
  const format = args.format || "domains";
  const response = await client.getApiV2<Row>("/accounts/export", [
    ...toV2FilterPairs(args),
    ...(args.preset
      ? ([["preset", args.preset]] as Array<[string, string]>)
      : []),
    ["format", format],
    ["max_rows", String(args.max_rows || 1000)]
  ]);
  const data = (response?.data || {}) as Row;
  return toToolOutput({
    format: data.format || format,
    row_count: data.row_count ?? 0,
    accounts_read: data.accounts_read ?? 0,
    truncated: Boolean(data.truncated),
    columns: ((data.columns || []) as string[])
      .map((column) => publishedColumnName(String(column)))
      .filter(Boolean),
    preview: data.preview || [],
    url: data.url || "",
    url_valid_for: "at least 24 hours"
  });
}

export const exportAudienceTool = {
  name: "export_audience",
  description:
    "Build an ad audience or a sequencing list as a CSV and get a download link, without loading the rows into the conversation. format=domains (default) or company_page_urls gives one row per company (for ad platforms). Contact lists are not exportable yet; use get_account_brief for the people at an account. Takes the same filters and presets as find_accounts (e.g. preset advertising_list or sell_now). Returns row_count, a 10-row preview and `url`; share the link rather than pasting rows.",
  inputSchema: {
    type: "object",
    properties: {
      format: {
        type: "string",
        enum: [...FORMATS],
        description: "Default domains."
      },
      max_rows: { type: "number", description: "1-10000. Default 1000." },
      preset: { type: "string", enum: [...V2_PRESETS] },
      ...V2_FILTER_JSON_SCHEMA
    },
    required: []
  }
};
