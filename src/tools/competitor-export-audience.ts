/**
 * export_audience — a domain, company page or contact list as a
 * CSV link, built on the server so the rows never enter the context.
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

const FORMATS = ["domains", "company_page_urls", "contacts"] as const;
const CONTACT_TYPES = ["engaged", "buying_committee", "both"] as const;

// The API's name for people with signals of their own.
const API_CONTACT_TYPE: Record<string, string> = {
  engaged: "signal_contacts",
  buying_committee: "buying_committee",
  both: "both"
};

export const ExportAudienceSchema = z.object({
  format: z.enum(FORMATS).optional(),
  contact_type: z.enum(CONTACT_TYPES).optional(),
  max_rows: z.number().int().min(1).max(10000).optional(),
  preset: z.enum(V2_PRESETS).optional(),
  ...V2FilterShape
});

export type ExportAudienceInput = z.infer<typeof ExportAudienceSchema>;

export async function handleExportAudience(
  client: LetterboxClient,
  args: ExportAudienceInput
): Promise<string> {
  const format = args.format || "domains";
  const response = await client.getApiV2<Row>("/accounts/export", [
    ...toV2FilterPairs(args),
    ...(args.preset
      ? ([["preset", args.preset]] as Array<[string, string]>)
      : []),
    ["format", format],
    ...(format === "contacts"
      ? ([
          ["contact_type", API_CONTACT_TYPE[args.contact_type || "both"]]
        ] as Array<[string, string]>)
      : []),
    ["max_rows", String(args.max_rows || 1000)]
  ]);
  const data = (response?.data || {}) as Row;
  return toToolOutput({
    format: data.format || format,
    ...(format === "contacts"
      ? { contact_type: args.contact_type || "both" }
      : {}),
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
    "Build an ad audience or a sequencing list as a CSV and get a download link, without loading the rows into the conversation. format=domains (default) or company_page_urls gives one row per company (for ad platforms); format=contacts gives one row per person with their business email and phone (contact_type engaged, buying_committee or both). Takes the same filters and presets as find_accounts (e.g. preset advertising_list or sell_now). Returns row_count, a 10-row preview and `url`; share the link rather than pasting rows.",
  inputSchema: {
    type: "object",
    properties: {
      format: {
        type: "string",
        enum: [...FORMATS],
        description: "Default domains."
      },
      contact_type: {
        type: "string",
        enum: [...CONTACT_TYPES],
        description: "With format=contacts. Default both."
      },
      max_rows: { type: "number", description: "1-10000. Default 1000." },
      preset: { type: "string", enum: [...V2_PRESETS] },
      ...V2_FILTER_JSON_SCHEMA
    },
    required: []
  }
};
