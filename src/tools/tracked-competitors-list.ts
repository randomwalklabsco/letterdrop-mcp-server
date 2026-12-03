/**
 * list_tracked_competitors — the competitors this workspace tracks, over
 * GET /api/v2/tracked-competitors.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { toPublishedRecord } from "../client/business-contact.js";

export const TrackedCompetitorsListSchema = z.object({});

export type TrackedCompetitorsListInput = z.infer<
  typeof TrackedCompetitorsListSchema
>;

export async function handleTrackedCompetitorsList(
  client: LetterboxClient,
  _args: TrackedCompetitorsListInput
): Promise<string> {
  const competitors = await client.listTrackedCompetitors();
  return JSON.stringify(
    {
      tracked_competitors: competitors.map((competitor) => {
        const published = toPublishedRecord(competitor);
        return {
          competitor_domain: published.competitor_domain ?? "",
          competitor_name: published.competitor_name ?? "",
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

export const trackedCompetitorsListTool = {
  name: "list_tracked_competitors",
  description:
    "List the competitors this workspace tracks, in the order they were added, each with `competitor_domain`, `competitor_name` (the name account_competitors uses in the other tools) and the exec and company pages monitored for it. Use it to answer which competitors are tracked and to get exact competitor names for filters.",
  inputSchema: {
    type: "object",
    properties: {},
    required: []
  }
};
