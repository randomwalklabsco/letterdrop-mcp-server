/**
 * get_public_profile — everything public about one person, from their profile
 * URL, and their recent content, over GET /api/v2/public-profiles/lookup.
 *
 * Works for anyone, not only people in the workspace. The person's own
 * location is left out, as on every tool here (README, "What it returns");
 * where each job is based stays.
 */

import { z } from "zod";
import {
  LetterboxApiError,
  type LetterboxClient
} from "../client/letterbox-client.js";
import type { QueryPairs } from "../client/api-v2-query.js";
import { toPublishedRecord } from "../client/business-contact.js";

export const GetPublicProfileSchema = z.object({
  profile_url: z
    .string()
    .trim()
    .min(1)
    .max(500)
    .describe("The person's profile URL"),
  content_within_days: z
    .number()
    .int()
    .min(1)
    .max(90)
    .optional()
    .describe("Content from the last N days, 1-90. Default 90."),
  max_content: z
    .number()
    .int()
    .min(0)
    .max(100)
    .optional()
    .describe(
      "At most this many content items, newest first, 0-100. Default 25. 0 skips content."
    )
});

export type GetPublicProfileInput = z.infer<typeof GetPublicProfileSchema>;

export function toPublicProfileQuery(args: GetPublicProfileInput): QueryPairs {
  const query: QueryPairs = [["contact_linkedin_url", args.profile_url]];
  if (args.content_within_days !== undefined) {
    query.push(["content_within_days", String(args.content_within_days)]);
  }
  if (args.max_content !== undefined) {
    query.push(["max_content", String(args.max_content)]);
  }
  return query;
}

export async function handleGetPublicProfile(
  client: LetterboxClient,
  args: GetPublicProfileInput
): Promise<string> {
  let result;
  try {
    result = await client.lookupPublicProfile(toPublicProfileQuery(args));
  } catch (error) {
    // The API names its own parameter; the agent only knows profile_url.
    if (error instanceof LetterboxApiError && error.status === 422) {
      // Keep the API's reason, in the agent's parameter name.
      const reason = (error.message || "")
        .replace(/contact_linkedin_url/g, "profile_url")
        .trim();
      throw new LetterboxApiError(
        reason ||
          "profile_url must be a person's profile URL (one whose path is /in/<name>), content_within_days 1-90, max_content 0-100.",
        422,
        error.code
      );
    }
    throw error;
  }
  return JSON.stringify(
    {
      public_profile: toPublishedRecord(result.public_profile),
      data_as_of: result.data_as_of
    },
    null,
    2
  );
}

export const getPublicProfileTool = {
  name: "get_public_profile",
  description:
    "Get everything public about one person from their profile URL: name, current title, about, full job history, education, skills, interests, projects, and their content from the last 90 days (their own content, content they shared, and comments they left, newest first). Works for anyone, not just people in your Competitor Signals table. Use it to research a person before outreach, or to check whether someone has put out content on a topic you care about. To find people at an account, use get_account_brief instead. An uncached lookup uses workspace credits; the same person is cached for a day.",
  inputSchema: {
    type: "object",
    properties: {
      profile_url: {
        type: "string",
        description: "The person's profile URL"
      },
      content_within_days: {
        type: "number",
        description: "Content from the last N days, 1-90. Default 90."
      },
      max_content: {
        type: "number",
        description:
          "At most this many content items, newest first, 0-100. Default 25. 0 skips content."
      }
    },
    required: ["profile_url"]
  }
};
