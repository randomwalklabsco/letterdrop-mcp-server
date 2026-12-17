/**
 * Workspace setup: the app's setup wizard as tools, over /api/v2/setup*.
 *
 * An agent answers the wizard for a new workspace: the competitors and roles
 * to track, where leads go, Letterdrop's CRM fields and the customer field.
 * It then turns monitoring on and checks that a lead arrives in the expected
 * format. Signing in to Slack, the CRM or the ad platform stays with the
 * user in a browser: the status hands them the link for each of those, and
 * create_sign_in_link gives the direct sign-in link for Slack and the CRM.
 *
 * The API enforces the rules whatever is sent: only a workspace member who
 * can edit settings may change setup, a webhook URL at a private address or a
 * Slack channel outside the connected workspace is refused, and a workspace
 * whose monitoring is already on cannot be re-saved or finished twice.
 * Finishing names the workspace the user agreed to, so a sign-in that
 * switched workspace in between turns nothing on.
 */

import { z } from "zod";
import {
  isUnauthorizedError,
  type LetterboxClient
} from "../client/letterbox-client.js";

type Row = Record<string, any>;

const json = (value: unknown) => JSON.stringify(value, null, 2);
const withoutUndefined = (value: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(value).filter(([, entry]) => entry !== undefined)
  );

/**
 * The tool that does each setup step. A step that is not listed, or that the
 * API marks `needs_person`, is done by a person in the browser. A test checks
 * that every tool named here is registered.
 */
export const SETUP_STEP_TOOLS: Record<string, string> = {
  buyer_filters: "update_knowledge_base_buyer_filters",
  who_we_sell_to: "update_knowledge_base_company_context",
  competitors: "update_setup",
  lead_destination: "update_setup",
  monitoring: "finish_setup"
};

const SIGN_IN_INTEGRATIONS = ["slack", "hubspot", "salesforce"] as const;
type SignInIntegration = (typeof SIGN_IN_INTEGRATIONS)[number];

/**
 * The sign-ins a person does that create_sign_in_link has a direct link for,
 * by setup step. The ad platform's sign-in is not one of them.
 */
export const SETUP_SIGN_IN_STEPS: Record<string, SignInIntegration[]> = {
  crm: ["hubspot", "salesforce"],
  slack: ["slack"]
};

/**
 * The setup status with the tool for each step the agent can still do, and
 * the sign-in link tool on each sign-in step that has one.
 */
function withStepTools(status: Row): Row {
  if (!Array.isArray(status?.steps)) return status;
  return {
    ...status,
    steps: status.steps.map((step: Row) => {
      if (step?.status !== "todo") return step;
      const signInIntegrations = SETUP_SIGN_IN_STEPS[step?.step];
      if (step?.needs_person) {
        return signInIntegrations
          ? {
              ...step,
              sign_in_tool: "create_sign_in_link",
              sign_in_integrations: signInIntegrations
            }
          : step;
      }
      const tool = SETUP_STEP_TOOLS[step?.step];
      return tool ? { ...step, tool } : step;
    })
  };
}

const FINISHING_DOES =
  "Finishing turns monitoring on. Letterdrop builds the competitor workflows with the saved lead destination and starts finding the tracked people at the competitors; invitations to those people then go out on the professional network from the workspace's linked seats, and leads start arriving at the destination. It cannot be undone from here.";

// ── get_setup_status ───────────────────────────────────────────────

const SETUP_EXTRAS = [
  "slack_channels",
  "crm_fields",
  "customer_field",
  "sample_lead"
] as const;

export const GetSetupStatusSchema = z
  .object({
    include: z.array(z.enum(SETUP_EXTRAS)).optional(),
    slack_channel_name_contains: z.string().optional()
  })
  .strict();

export async function handleGetSetupStatus(
  client: LetterboxClient,
  args: z.infer<typeof GetSetupStatusSchema>
): Promise<string> {
  const status = withStepTools(await client.getSetupApiV2("/setup-status"));
  const extras: Record<string, () => Promise<Row>> = {
    slack_channels: () =>
      client.getSetupApiV2(
        "/setup/slack-channels",
        args.slack_channel_name_contains
          ? [["name_contains", args.slack_channel_name_contains]]
          : []
      ),
    crm_fields: () => client.getSetupApiV2("/setup/crm-fields"),
    customer_field: () => client.getSetupApiV2("/setup/customer-field"),
    sample_lead: () => client.getSetupApiV2("/setup/sample-lead")
  };
  const wanted = [...new Set(args.include || [])];
  const answers = await Promise.allSettled(
    wanted.map((extra) => extras[extra]())
  );
  const included: Row = {};
  answers.forEach((answer, position) => {
    if (answer.status === "fulfilled") {
      included[wanted[position]] = answer.value;
      return;
    }
    // A refused token is the sign-in's problem, not this part's: let it reach
    // the client as the sign-in-again challenge.
    if (isUnauthorizedError(answer.reason)) throw answer.reason;
    // Any other part that cannot be read (Slack not linked yet, say) is
    // reported in place instead of failing the whole status.
    included[wanted[position]] = {
      unavailable:
        answer.reason instanceof Error ? answer.reason.message : "Unavailable"
    };
  });
  return json({ ...status, ...included });
}

export const getSetupStatusTool = {
  name: "get_setup_status",
  description:
    "Where a workspace's Letterdrop setup stands. Call it first when the user asks to set up Letterdrop, and again after each change. `workspace_id` and `workspace_name` say which workspace this is: tell the user, and keep the id for finish_setup. `steps` lists crm, buyer_filters, who_we_sell_to, competitors, lead_destination, slack, monitoring (and ads where the ads pilot is on), each `done` or `todo`. A todo step with `needs_person: true` is a browser sign-in only a person can do: give the user the step's link (`connect_url`, or `setup_url` on some workspaces) and `next_step`, then check again. When that step also has `sign_in_tool`, that tool gives a direct sign-in link for one of its `sign_in_integrations`, which saves the user finding the button. A todo step with `tool` is one you do with that tool, after asking the user for the answer. `saved` is what is stored so far (a webhook is shown by host only); `saved.tracks_all_standard_roles: true` means no roles were chosen, so every standard role is tracked: account executives, sales engineers, sales leaders and customer success. `ready_to_finish` says whether finish_setup would be accepted and `finish_blockers` what it still needs. `include` adds, in the same call: `slack_channels` (the public channels a lead can be sent to; narrow with `slack_channel_name_contains`), `crm_fields` (Letterdrop's CRM fields and which exist), `customer_field` (how a customer is told from a prospect) and `sample_lead` (the exact shape of a delivered lead; for a webhook its `other_feeds` lists the two other kinds of row the same URL receives). A part that cannot be read yet comes back as `unavailable` with the reason.",
  inputSchema: {
    type: "object",
    properties: {
      include: {
        type: "array",
        items: { type: "string", enum: [...SETUP_EXTRAS] },
        description:
          "Extra parts to read in the same call. slack_channels and crm_fields need a workspace member who can edit settings."
      },
      slack_channel_name_contains: {
        type: "string",
        description:
          "With include slack_channels: only channels whose name contains this text."
      }
    },
    additionalProperties: false
  }
};

// ── create_sign_in_link ────────────────────────────────────────────

export const CreateSignInLinkSchema = z
  .object({
    integration: z.enum(SIGN_IN_INTEGRATIONS),
    salesforce_sandbox: z.boolean().optional()
  })
  .strict()
  .refine(
    (value) =>
      value.salesforce_sandbox === undefined ||
      value.integration === "salesforce",
    { message: "salesforce_sandbox only applies to integration salesforce." }
  );

export async function handleCreateSignInLink(
  client: LetterboxClient,
  args: z.infer<typeof CreateSignInLinkSchema>
): Promise<string> {
  return json(
    await client.writeSetupApiV2(
      "post",
      "/setup/sign-in-link",
      withoutUndefined(args)
    )
  );
}

export const createSignInLinkTool = {
  name: "create_sign_in_link",
  description:
    "Get the link the user opens to sign in to Slack, HubSpot or Salesforce and attach it to the workspace. It is the link the Letterdrop app's own button opens, so the user approves in that system and lands back in Letterdrop. Use it for a todo `crm` or `slack` step in get_setup_status. Ask the user which CRM they use, and for Salesforce whether it is a sandbox, before asking for a CRM link: do not guess. Give `sign_in_url` to the user in this conversation and nowhere else: whoever opens it attaches their own account to this workspace. Never ask for a password or a token; the user signs in on that system's own page. `expires_in_minutes` says how long the link works (10 for Slack, 30 for Salesforce); after that, ask for a new one. `letterdrop_login_required: true` (HubSpot) means the user must already be signed in to Letterdrop in that browser, as someone who can manage the workspace's CRM, or the sign-in does not complete. When the user says they are done, call get_setup_status again: the step reads `done` once it worked. Refused when that integration is in place already (for a CRM link, when either CRM is): replacing one is done in Letterdrop on the Integrations page, and the refusal gives that page's address. If no link can be made, the refusal gives the same address to hand the user instead. Needs a workspace member who can edit settings and use that integration's page in the app.",
  inputSchema: {
    type: "object",
    properties: {
      integration: {
        type: "string",
        enum: [...SIGN_IN_INTEGRATIONS],
        description: "Which sign-in the link is for."
      },
      salesforce_sandbox: {
        type: "boolean",
        description:
          "Only with integration salesforce: true when the user's Salesforce is a sandbox. Default: production."
      }
    },
    required: ["integration"],
    additionalProperties: false
  }
};

// ── update_setup ───────────────────────────────────────────────────

const TRACKED_ROLES = [
  "account_executive",
  "sales_engineer",
  "sales_leadership",
  "customer_success"
] as const;
const LEAD_DESTINATIONS = [
  "slack",
  "hubspot",
  "salesforce",
  "webhook"
] as const;
const RECORD_TYPES = ["contact", "lead"] as const;
const OWNER_STRATEGIES = [
  "account_owner",
  "one_person",
  "round_robin"
] as const;
const SIGNAL_FIELDS = [
  "sales_cycle_stage",
  "priority",
  "reasoning",
  "location",
  "company_location"
] as const;

export const UpdateSetupSchema = z
  .object({
    competitor_domains: z.array(z.string()).optional(),
    tracked_roles: z.array(z.enum(TRACKED_ROLES)).optional(),
    tracked_job_titles: z.array(z.string()).optional(),
    lead_destination: z.enum(LEAD_DESTINATIONS).optional(),
    webhook_url: z.string().optional(),
    slack_channel_id: z.string().optional(),
    crm_delivery: z
      .object({
        record_type: z.enum(RECORD_TYPES).optional(),
        log_activity: z.boolean().optional(),
        owner: z
          .object({
            strategy: z.enum(OWNER_STRATEGIES),
            owner_email: z.string().optional(),
            owner_emails: z.array(z.string()).optional()
          })
          .strict()
          .optional(),
        signal_fields: z.record(z.enum(SIGNAL_FIELDS), z.string()).optional()
      })
      .strict()
      .optional()
  })
  .strict()
  .refine(
    (value) => Object.values(value).some((entry) => entry !== undefined),
    { message: "Send at least one setup answer" }
  );

export async function handleUpdateSetup(
  client: LetterboxClient,
  args: z.infer<typeof UpdateSetupSchema>
): Promise<string> {
  return json(
    withStepTools(
      await client.writeSetupApiV2("put", "/setup", withoutUndefined(args))
    )
  );
}

export const updateSetupTool = {
  name: "update_setup",
  description:
    "Save answers to the setup wizard for a workspace whose monitoring is not on yet. Send only what changes; a list you send replaces the stored list, and everything you leave out is kept. Make one call at a time and wait for its answer: two saves that both change where leads go can undo each other. Nothing is turned on and nobody is contacted: that is finish_setup. Ask the user for each answer; do not guess competitors, the destination or a webhook URL. `lead_destination` is where leads go, with its details in the same or a later call: `webhook_url` for webhook (Clay, a spreadsheet, the user's own endpoint), `slack_channel_id` for slack (an id from get_setup_status with include slack_channels; Slack must be linked first), `crm_delivery` for hubspot or salesforce (that CRM must be linked first). The API refuses a webhook URL at a private address, a Slack channel outside the linked Slack workspace, and a competitor or CRM destination the plan does not include. It also refuses a competitor that is not a company's website domain: a name, a page address such as a profile link, the workspace's own domain, or a site that is not an employer. Nothing is saved then. Once monitoring is on this is refused: those settings are changed in Letterdrop. Returns the setup status. Needs a workspace member who can edit settings.",
  inputSchema: {
    type: "object",
    properties: {
      competitor_domains: {
        type: "array",
        items: { type: "string" },
        description:
          "Website domains of the competitors to track, such as gong.io (50 at most): the bare domain, not a page address. Replaces the stored list."
      },
      tracked_roles: {
        type: "array",
        items: { type: "string", enum: [...TRACKED_ROLES] },
        description:
          "Which roles to track at those competitors. Each adds that role's standard job titles. Together with tracked_job_titles it replaces the stored titles. With no roles and no titles saved, every standard role is tracked."
      },
      tracked_job_titles: {
        type: "array",
        items: { type: "string" },
        description:
          "Extra job titles to track at those competitors. Together with tracked_roles it replaces the stored titles."
      },
      lead_destination: {
        type: "string",
        enum: [...LEAD_DESTINATIONS],
        description:
          "Where leads go. Switching destination drops the previous destination's details."
      },
      webhook_url: {
        type: "string",
        description:
          "webhook: the https URL each lead is sent to as JSON, with the workspace API key in the api-key header. After finishing, the same URL receives three kinds of row; get_setup_status with include sample_lead shows each."
      },
      slack_channel_id: {
        type: "string",
        description:
          "slack: the id of a public channel, from get_setup_status with include slack_channels. A channel created in the last few minutes may not be listed yet; wait a few minutes and read the list again."
      },
      crm_delivery: {
        type: "object",
        description:
          "hubspot or salesforce: how records are written. A key you leave out is kept.",
        properties: {
          record_type: {
            type: "string",
            enum: [...RECORD_TYPES],
            description:
              "contact (with its company) or lead. lead is Salesforce only."
          },
          log_activity: {
            type: "boolean",
            description:
              "Log each signal as an activity on the record. Default true."
          },
          owner: {
            type: "object",
            properties: {
              strategy: {
                type: "string",
                enum: [...OWNER_STRATEGIES],
                description:
                  "Who owns each record: account_owner (the account's owner), one_person, or round_robin."
              },
              owner_email: {
                type: "string",
                description:
                  "The one person, or for account_owner the fallback when the account has no owner."
              },
              owner_emails: {
                type: "array",
                items: { type: "string" },
                description: "round_robin: the people to rotate through."
              }
            },
            required: ["strategy"],
            additionalProperties: false
          },
          signal_fields: {
            type: "object",
            description:
              "Optional: write a signal to one of the user's own CRM fields, by the field's API name. Replaces the stored mapping.",
            properties: Object.fromEntries(
              SIGNAL_FIELDS.map((signal) => [signal, { type: "string" }])
            ),
            additionalProperties: false
          }
        },
        additionalProperties: false
      }
    },
    additionalProperties: false
  }
};

// ── create_crm_fields ──────────────────────────────────────────────

const CRMS = ["hubspot", "salesforce"] as const;

export const CreateCrmFieldsSchema = z
  .object({
    crm: z.enum(CRMS).optional(),
    // Required: the user picks the fields, so there is no "create them all".
    fields: z.array(z.string().min(1)).min(1).max(50)
  })
  .strict();

export async function handleCreateCrmFields(
  client: LetterboxClient,
  args: z.infer<typeof CreateCrmFieldsSchema>
): Promise<string> {
  return json(
    await client.writeSetupApiV2(
      "post",
      "/setup/crm-fields",
      withoutUndefined(args)
    )
  );
}

export const createCrmFieldsTool = {
  name: "create_crm_fields",
  description:
    "Create the Letterdrop fields the user picked in the CRM linked to the workspace (HubSpot or Salesforce), so competitor signals can be written to records. Read the list first with get_setup_status (include crm_fields), show the user the fields that do not exist yet, let them choose which to create, and get their go-ahead: this changes their CRM's schema. Send exactly the names they chose in `fields`; there is no create-everything call. A field that already exists is left as it is and nothing is changed or removed, so it is safe to rerun. `results` says created, existing or failed per field, with the CRM's reason for a failure (usually the CRM user that was linked lacks permission to create fields). Needs a workspace member who can edit settings and use the CRM page.",
  inputSchema: {
    type: "object",
    properties: {
      crm: {
        type: "string",
        enum: [...CRMS],
        description:
          "Which linked CRM. Default: the lead destination when that is a CRM, else the one that is linked."
      },
      fields: {
        type: "array",
        items: { type: "string" },
        minItems: 1,
        maxItems: 50,
        description:
          "The field names the user chose, from the crm_fields list (50 at most)."
      }
    },
    required: ["fields"],
    additionalProperties: false
  }
};

// ── set_customer_field ─────────────────────────────────────────────

export const SetCustomerFieldSchema = z
  .object({
    mode: z.enum(["closed_won_deals", "crm_field"]),
    crm: z.enum(CRMS).optional(),
    field_name: z.string().optional(),
    values: z.array(z.string()).optional()
  })
  .strict();

export async function handleSetCustomerField(
  client: LetterboxClient,
  args: z.infer<typeof SetCustomerFieldSchema>
): Promise<string> {
  return json(
    await client.writeSetupApiV2(
      "put",
      "/setup/customer-field",
      withoutUndefined(args)
    )
  );
}

export const setCustomerFieldTool = {
  name: "set_customer_field",
  description:
    "Say how Letterdrop tells an existing customer from a prospect, so customers stay out of outreach lists. `closed_won_deals` (the default) reads it from won deals. `crm_field` uses a field on the company record instead (HubSpot company, Salesforce Account): send `crm`, the field's API name as `field_name` (for example lifecyclestage or Type) and the `values` that mean customer. Ask the user which field and values their team uses; do not guess. The API refuses a field the CRM does not have. It replaces the stored rule and changes who counts as a customer everywhere in Letterdrop, so confirm with the user first. Read the current rule with get_setup_status (include customer_field). Needs a workspace member who can edit settings.",
  inputSchema: {
    type: "object",
    properties: {
      mode: {
        type: "string",
        enum: ["closed_won_deals", "crm_field"],
        description: "closed_won_deals, or crm_field with the three keys below."
      },
      crm: {
        type: "string",
        enum: [...CRMS],
        description: "crm_field: which linked CRM the field is in."
      },
      field_name: {
        type: "string",
        description:
          "crm_field: the API name of a field on the company record. Letters, digits and underscores."
      },
      values: {
        type: "array",
        items: { type: "string" },
        description: "crm_field: the values of that field that mean customer."
      }
    },
    required: ["mode"],
    additionalProperties: false
  }
};

// ── finish_setup ───────────────────────────────────────────────────

export const FinishSetupSchema = z
  .object({
    confirm: z.boolean().optional(),
    workspace_id: z.string().min(1).max(64).optional()
  })
  .strict()
  .refine((value) => value.confirm !== true || Boolean(value.workspace_id), {
    message:
      "With confirm: true, send workspace_id: the workspace_id the summary showed the user."
  });

export async function handleFinishSetup(
  client: LetterboxClient,
  args: z.infer<typeof FinishSetupSchema>
): Promise<string> {
  if (args.confirm !== true) {
    // A dry run: what would be turned on, for the user to approve.
    const status = await client.getSetupApiV2("/setup-status");
    return json({
      finished: false,
      needs_confirmation: true,
      workspace_id: status.workspace_id || "",
      workspace_name: status.workspace_name || "",
      ready_to_finish: status.ready_to_finish === true,
      finish_blockers: status.finish_blockers || [],
      saved: status.saved || {},
      what_finishing_does: FINISHING_DOES,
      next_step: status.saved?.monitoring_on
        ? "Monitoring is already on for this workspace. There is nothing to finish."
        : status.ready_to_finish === true
          ? "Show the user this summary, naming the workspace, and what finishing does. Only after they say yes in this conversation, call finish_setup with confirm: true and this workspace_id."
          : "Setup cannot finish yet. Do the steps in finish_blockers first (get_setup_status says how), then come back."
    });
  }
  return json(
    withStepTools(
      await client.writeSetupApiV2("post", "/setup/finish", {
        confirm: true,
        workspace_id: args.workspace_id
      })
    )
  );
}

export const finishSetupTool = {
  name: "finish_setup",
  description: `Turn monitoring on for a workspace whose setup answers are saved. ${FINISHING_DOES} Call it without confirm first: that changes nothing and returns the workspace's name and id and the saved answers to show the user. Send confirm: true, with that \`workspace_id\`, only after the user said yes in this conversation. The API refuses it, listing finish_blockers, until the buyer filters, the who-we-sell-to answer, the competitors and the lead destination are in place. It also refuses with workspace_changed when the active workspace is no longer the one the user agreed to (read the status again and ask again), and with workflows_not_created when the workflows could not be built (monitoring stays off; try again). In the answer, \`finish.result\` is finished, or already_finished on a workspace that was already live, where nothing changes. \`finish.workflows\` is created, or kept_existing (the workspace already had competitor workflows: they stay as they are, paused ones stay paused, and the saved destination was not put on them, so tell the user to open the workflow and check that it is on and where its delivery step sends), and \`finish.workflow_url\` opens the workflow. Needs a workspace member who can edit settings.`,
  inputSchema: {
    type: "object",
    properties: {
      confirm: {
        type: "boolean",
        description:
          "true only after the user approved turning monitoring on. Left out: a dry run that returns the summary to show them."
      },
      workspace_id: {
        type: "string",
        description:
          "Required with confirm: true. The workspace_id the dry run returned, so the yes applies to that workspace only."
      }
    },
    additionalProperties: false
  }
};

// ── send_test_lead ─────────────────────────────────────────────────

export const SendTestLeadSchema = z.object({}).strict();

export async function handleSendTestLead(
  client: LetterboxClient,
  _args: z.infer<typeof SendTestLeadSchema>
): Promise<string> {
  return json(await client.writeSetupApiV2("post", "/setup/test-lead", {}));
}

export const sendTestLeadTool = {
  name: "send_test_lead",
  description:
    "Prove the saved lead destination works by sending it one made-up sample. Tell the user before calling: something arrives in their system. webhook: sends the sample (Jordan Sample at Acme Corp) to the saved URL now, before or after finishing, and returns `delivered`, the `http_status` the endpoint answered and the `sample` that was sent, so you can compare it with what arrived (in Clay: one new row with these columns). When it did not arrive, `failure_reason` is refused (the endpoint answered with an error) or unreachable (it did not answer). The test never carries the workspace's key: the api-key header holds a placeholder (`placeholder_key: true`), so an endpoint that checks that header refuses the test while real leads, which carry the key, go through. The test goes straight to the saved URL, so after a finish that answered kept_existing it does not prove that the existing workflows deliver there. slack: sends the sample through the live workflow, so finish_setup must come first; `delivered` is null because the channel cannot be read from here, so ask the user to confirm the message appeared. Wait two minutes before a second Slack test: a repeat inside that time is dropped. hubspot or salesforce: writes one real test record for Letterdrop's own sample contact (not Jordan Sample) and returns `record_url` and `record_email`; ask the user to open it, check its owner and fields, and then delete it. Each call sends another sample. Needs a workspace member who can edit settings.",
  inputSchema: {
    type: "object",
    properties: {},
    additionalProperties: false
  }
};
