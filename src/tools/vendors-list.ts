/**
 * list_vendors — the vendors in your category (competitors) this workspace
 * tracks, over GET /api/v2/vendors.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { toPublishedRecord } from "../client/business-contact.js";

export const VendorsListSchema = z.object({});

export type VendorsListInput = z.infer<typeof VendorsListSchema>;

export async function handleVendorsList(
  client: LetterboxClient,
  _args: VendorsListInput
): Promise<string> {
  const vendors = await client.listVendors();
  return JSON.stringify(
    {
      vendors: vendors.map((vendor) => {
        const published = toPublishedRecord(vendor);
        return {
          vendor_domain: published.vendor_domain ?? "",
          vendor_name: published.vendor_name ?? "",
          monitored_profiles: (
            (published.monitored_profiles as Array<Record<string, unknown>>) ||
            []
          ).map((profile) => ({
            profile_type: profile.profile_type ?? "",
            profile_url: profile.profile_url ?? ""
          }))
        };
      })
    },
    null,
    2
  );
}

export const vendorsListTool = {
  name: "list_vendors",
  description:
    "List the vendors in your category (competitors) this workspace tracks, in the order they were added, each with `vendor_domain`, `vendor_name` (the name account_vendors uses in the other tools) and the exec and company pages monitored for it. Use it to answer which vendors are tracked and to get exact vendor names for filters.",
  inputSchema: {
    type: "object",
    properties: {},
    required: []
  }
};
