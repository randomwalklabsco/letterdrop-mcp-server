/**
 * Get Outreach Instructions Tool
 *
 * Hands the Letterdrop Outreach instructions to whichever assistant is
 * connected, so a user who connected Letterdrop can say "set up my LinkedIn
 * outreach" with nothing else installed. The text is the open-source
 * letterdrop-outreach plugin's skills, copied in by
 * scripts/sync-outreach-instructions.mjs.
 *
 * It reads nothing from Letterdrop and changes nothing. The instructions tell
 * the assistant to show every message to the user for approval before anything
 * is sent, and nothing is sent by this server.
 */

import { z } from "zod";
import type { LetterboxClient } from "../client/letterbox-client.js";
import { OUTREACH_INSTRUCTION_FILES } from "../outreach-instructions.generated.js";

export const OUTREACH_TOPICS = Object.keys(OUTREACH_INSTRUCTION_FILES) as [
  keyof typeof OUTREACH_INSTRUCTION_FILES,
  ...(keyof typeof OUTREACH_INSTRUCTION_FILES)[]
];

export const GetOutreachInstructionsSchema = z.object({
  topic: z.enum(OUTREACH_TOPICS)
});

export type GetOutreachInstructionsInput = z.infer<
  typeof GetOutreachInstructionsSchema
>;

/**
 * The skills were written as a plugin: they mention other skills and files
 * under references/. Here each of those is another topic of this tool.
 */
const HOW_TO_READ = `These are the Letterdrop Outreach instructions. Read all of them and follow them. The Letterdrop connector they mention is the one you are using now.

When they mention another skill or a file, call get_outreach_instructions again:
- the competitor-monitoring skill: topic "reading_letterdrop_data"
- references/api-and-connector-fields.md: topic "letterdrop_field_names"
- the linkedin-outreach skill: topic "linkedin_outreach"
- the email-outreach skill: topic "email_outreach"
- references/smartlead.md, apollo.md, hubspot.md, other-tools.md: topics "smartlead", "apollo", "hubspot", "other_email_tools"

Skip anything that applies only to Claude Code (API keys, scripts, plugin options).

---

`;

export async function handleGetOutreachInstructions(
  _client: LetterboxClient,
  args: GetOutreachInstructionsInput
): Promise<string> {
  return HOW_TO_READ + OUTREACH_INSTRUCTION_FILES[args.topic];
}

export const getOutreachInstructionsTool = {
  name: "get_outreach_instructions",
  description:
    'Instructions for working the user\'s Letterdrop leads: daily LinkedIn and email outreach, with every message approved by the user first. Call this first, with topic "linkedin_outreach" or "email_outreach", whenever the user asks to set up or run outreach, contact their leads, follow up, or answer replies, then follow what it returns. It reads nothing from the workspace and changes nothing.',
  inputSchema: {
    type: "object",
    properties: {
      topic: {
        type: "string",
        enum: OUTREACH_TOPICS,
        description:
          'Start with "linkedin_outreach" or "email_outreach". The other topics are sections those instructions point to.'
      }
    },
    required: ["topic"]
  }
};
