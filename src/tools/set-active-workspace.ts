/**
 * Set Active Workspace Tool
 *
 * Switches the workspace every other tool reads, without reconnecting. The API
 * re-checks that the user can still reach the target workspace, on this call
 * and on every call after it.
 */

import { z } from "zod";
import {
  LetterboxApiError,
  type LetterboxClient
} from "../client/letterbox-client.js";

// A workspace id is a 24-character hex id (letterbox WorkspaceSwitchBodyV2).
export const WORKSPACE_ID_PATTERN = "^[a-f0-9]{24}$";

export const SetActiveWorkspaceSchema = z.object({
  publication_id: z
    .string()
    .regex(
      new RegExp(WORKSPACE_ID_PATTERN, "i"),
      "Use a workspace id from list_workspaces"
    )
    .describe(
      "The workspace id to switch to. Get valid ids from list_workspaces."
    )
});

export type SetActiveWorkspaceInput = z.infer<typeof SetActiveWorkspaceSchema>;

/** What the user can do about a refused switch, in a sentence. */
function switchFailureReason(error: Error): string {
  if (error instanceof LetterboxApiError) {
    // A 422 whose message names the field is the body failing validation (a
    // bad id); only the other 422, a connection with no user, needs a
    // reconnect.
    if (
      error.status === 422 &&
      error.code === "invalid_request" &&
      !error.message.trim().startsWith("workspace_id:")
    ) {
      return `${error.message} This sign-in is not tied to a user (an API key or an older sign-in), so it cannot switch workspaces. Sign in to Letterdrop again and try again.`;
    }
    if (error.status === 404 && error.code === "workspace_not_found") {
      return `${error.message} The user has no access to that workspace; call list_workspaces for the ids this sign-in can use.`;
    }
  }
  return error.message;
}

export async function handleSetActiveWorkspace(
  client: LetterboxClient,
  args: SetActiveWorkspaceInput
): Promise<string> {
  try {
    const workspace = await client.setActiveWorkspace(args.publication_id);

    if (!workspace) {
      return "Workspace switch did not return a result. Please try again.";
    }

    return `Active workspace switched to ${workspace.name || "the selected workspace"} (id: \`${workspace.publicationId}\`). Subsequent tools will read this workspace.`;
  } catch (error) {
    if (error instanceof Error) {
      throw new Error(
        `Failed to switch workspace: ${switchFailureReason(error)}`,
        {
          cause: error
        }
      );
    }
    throw error;
  }
}

export const setActiveWorkspaceTool = {
  name: "set_active_workspace",
  description:
    "Switch the active workspace so subsequent tools read a different workspace, without signing in again. Call list_workspaces first to get valid workspace ids. Fails if the user does not have access to the target workspace.",
  inputSchema: {
    type: "object",
    properties: {
      publication_id: {
        type: "string",
        pattern: WORKSPACE_ID_PATTERN,
        description:
          "The workspace id to switch to. Get valid ids from list_workspaces."
      }
    },
    required: ["publication_id"]
  }
};
