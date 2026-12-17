export const LETTERDROP_ORCHESTRATION_PROMPT_NAME =
  "letterdrop_orchestration_playbook";

export const LETTERDROP_ORCHESTRATION_RESOURCE_NAME =
  "letterdrop_orchestration_guide";

export const LETTERDROP_ORCHESTRATION_RESOURCE_URI =
  "letterdrop://guides/orchestration-playbook";

// The data is for exactly these four jobs. The same wording is on
// docs.letterdrop.com/what-to-do and in the public API spec, so change them
// together. Sent as the server's `instructions` too, which clients read at
// initialize even when they never open the playbook. Every argument named here
// must exist on the tool it is named for; a test enforces that.
export const WHAT_TO_DO_SECTION = `## What to do with Letterdrop data (read this first)

Competitor-signal data is for exactly four jobs. Run them as written; do not invent other workflows, and do not build a scoring model.

1. **Reach out now** to High, Medium and Low priority prospects: \`prioritize_accounts\` (\`goal: "outreach"\`, the default). Contact Strong fit people (\`contact_fit\`) first, on the channels \`recommendedChannels\` marks true. It ranks by priority and includes historic-only prospects, which are still job 1. For the whole list beyond its \`limit\`, \`find_accounts\` with \`preset: "sell_now"\` and \`sort: "account_priority"\`, skipping rows whose \`work_status\` is \`dismissed\`, \`claimed\` or \`in_outreach\`.
2. **Market to** Nurture priority prospects (ads and automated campaigns, not 1:1 outreach): \`prioritize_accounts\` with \`goal: "nurture"\`.
3. **Alert the AE** on open deals where the buyer is also talking to a competitor: \`find_accounts\` with \`preset: "competitive_deals"\`, listing the columns you need in \`fields\`, including \`crm_latest_opp_owner_email\`. Tell that deal owner which competitor and who at the buyer; do not contact the buyer.
4. **Alert the CSM** on customers with competitor activity: \`find_accounts\` with \`crm_is_customer: true\`. Tell \`crm_account_owner_email\`; never send a customer prospecting outreach. A customer that signed in the last 90 days may be showing its own evaluation from before it bought; say so in the alert. Do not use \`preset: "customers_at_risk"\` for this job: it needs a closed-won deal in the CRM, so it misses customers known only from the CRM customer field.

Priority is the ranking. It already accounts for the signals, how many people are involved, recency, the cycle stage and CRM history. Do not re-weight it, multiply it, or add points for stage, contact count or signal type. Stage explains why an account is flagged; it is not a ranking input. Customers and accounts with an open deal never go into an outreach or marketing list. If a result looks wrong, report it rather than working around it with rules of your own. Guide: https://docs.letterdrop.com/what-to-do

High, Medium and Low are urgent: in Letterdrop's validation study (https://letterdrop.com/data-validation) 29% of High, 23% of Medium and 11% of Low accounts were winnable deals, against about 3% for a typical target list. Accounts whose signals are all historic (\`account_signal_is_historic\`, no dated signal) keep their priority: do not drop them or move them down for lack of a recent date; just do not describe those signals as recent.`;

const COMPETITOR_TASKS_SECTION = `## Competitor accounts: pick the tool by the job

- "Who should I (or a named rep) reach out to today, and why?" → \`prioritize_accounts\` (add \`owner_email\` for one rep, \`since\` for a daily run, \`goal: "advertising"\` for an ad audience). Repeat \`why_now\` as given and report \`excluded_counts\`; do not re-rank or add urgency.
- "What happened with the accounts we flagged?" → \`whats_changed\` with \`since\`.
- "What is Letterdrop worth / what did it source last quarter?" → \`get_roi_report\` with an explicit \`start_date\` and \`end_date\`. Keep sourced and influenced separate and quote the \`caveats\`.
- "Tell me about this company before my call" → \`get_account_brief\`.
- A specific list ("High priority accounts on HubSpot") → \`find_accounts\`; call \`describe_fields\` first when you need this workspace's competitor names, stages, owners or custom field values.
- An ad audience or sequence upload → \`export_audience\`, and share its \`url\` instead of pasting rows.
- When the user claims, rules out or confirms an account → \`update_account\`, only for accounts they named.
- These tools use the API's field names and values (\`account_id\`, \`account_priority\` High/Medium/Low/Nurture). A \`Buying Committee\` contact did not produce the account's signals; its \`what_they_did\` is empty by design.`;

const PEOPLE_SECTION = `## People, contact details and recommended channels

- Each person can carry a \`recommendedAction\` allocated by the workspace's current weekly email, social-network and call capacity plan.
- Read \`recommendedChannels.socialNetwork\`, \`.email\` and \`.call\` for machine-readable channel flags. Do not parse the action label when the booleans are available.
- Those flags are channels, not addresses. A person's business contact details are \`businessEmail\` and \`businessPhone\`, which this workspace has already found; use them rather than enriching the person again, and read a blank as not found yet, not as having none. No personal email or personal phone is ever returned.
- A blank \`recommendedAction\` means the current plan allocated no action to that contact or no current plan is available. Do not invent a recommendation, and do not treat the blank as evidence that the person is unreachable or unqualified.`;

const TARGET_ACCOUNTS_SECTION = `## Target accounts and vendors in your category

- \`list_target_accounts\` lists the companies on the workspace's Target Accounts page. \`add_target_accounts\` adds companies by domain and \`remove_target_accounts\` removes them by id or domain; both are writes, so confirm the exact list with the user first. Accounts synced from a CRM cannot be removed here; say so and point the user at the CRM.
- \`get_target_account_job_changes\` lists people who recently joined or were promoted at a target account and match the buying committee. It is empty until job-change tracking is turned on under Target Accounts; say that rather than reporting no movement.
- \`list_vendors\` lists the vendors in your category (competitors) this workspace tracks. Use its \`vendor_name\` values in \`account_vendors\` filters.
- These tools do not resolve company names to domains. Ask for a domain when the user names a company only by name.`;

const BUYER_FILTERS_SECTION = `## Buyer filters and company context

- \`get_knowledge_base_buyer_filters\` returns the workspace's definition of a buyer: the company filters and three tabs of job-title keywords, seniorities and locations — decision makers, end users (individual contributors) and the Full Buying Committee. That definition is what decides who appears as a buying-committee member, so read it before explaining why someone is or is not in a committee.
- \`update_knowledge_base_buyer_filters\` edits that definition list by list: within each group you send, a list you include replaces the stored list and a list you leave out is kept. To add one keyword, read the current list and send it back with the addition. The Full Buying Committee tab is editable too, but send it only when the user is changing the committee — it is generated in the background, and a committee you send is kept as the user's edit. It is a write and it changes what every future read returns, so confirm the exact change with the user first and tell them what it will affect.
- \`get_knowledge_base_company_context\` returns what the user's company does and who it sells to, from the Knowledge Base. Read it whenever you need their offer, for example to write outreach, instead of asking the user to describe their company.
- \`update_knowledge_base_company_context\` replaces that text. It is a write that steers AI-generated outreach and account research and may regenerate the closed-won profile, so confirm the exact new text with the user first.`;

const TEAM_ACTIVITY_AND_WORKFLOWS_SECTION = `## Activity toward your own team, and workflows

- \`get_activity_leads\` lists people showing activity on the workspace's own team members' and company pages' content and profiles, newest first. This is activity toward the user's team, not a competitor signal; do not mix the two when you report. Use \`activity_types: ["network_activity"]\` with dates for new network activity in a window.
- \`get_workflow\` describes one automation workflow (its source, filters and actions in order). \`get_workflow_lead_execution\` shows how one person moved through it: each step's status and the reason a filter passed or failed. Use them to answer "why did (or didn't) this person get contacted?". Both need the workflow's id, the last part of its URL in the app; ask for it if the user has not given it.

## One person's public profile

- \`get_public_profile\` takes a person's profile URL and returns their public profile (current title, about, job history, education, skills, interests, projects) and their content from the last 90 days: their own content, content they shared and replies they wrote, newest first. It works for anyone, not only people in the workspace. Use it to research someone before outreach, or to check whether a list of people has put out content on a topic the user cares about, then judge relevance yourself from \`content_text\`.
- It needs the profile URL; it does not search by name. To find people at an account, use \`get_account_brief\`.
- An uncached lookup uses workspace credits and the same person is cached for a day, so do not call it again for someone you already looked up in this conversation. Pass \`max_content: 0\` when you only need the profile.
- A not-found answer means the profile is private, deleted or could not be read; say so rather than guessing who the person is.`;

const ADS_SECTION = `## Ads: two draft campaigns on the Letterdrop audience

1. \`ads_status\` first. If \`campaigns_allowed\` is false, or \`image_ads_allowed\` is false and the user wants an image ad, give them \`next_step\` (re-link ads in Letterdrop) and stop.
2. \`ads_sync_audience\` puts the Letterdrop audience (\`sell_now\` by default, or \`marketing\`) and the exclusion list (customers, open deals, competitors) into the ad account. The ad platform takes up to 48 hours to match a new list; until \`ready\` is true, say so and come back later rather than retrying.
3. \`ads_create_campaign\` once per campaign: \`display\` (single image, website visits) and \`message\` (message ad with a lead form). Confirm the daily budget (at least 10) with the user. \`audience_too_small\` means the facets cut the audience under the platform's 300 minimum: drop or widen a facet.
4. \`ads_add_ad\` with the copy the user approved. For a message ad, ask the user who should send it and pass their name, profile link or person URN as \`sender\`; the platform must have approved them for the ad account. On \`sender_not_found\`, show the known senders and members and ask again. On \`sender_not_approved\`, give the user the link, the steps and the \`ad_details\` it returns.
5. Everything is a draft. Only \`ads_update_campaign\` with \`status: "ACTIVE"\` and \`confirm: true\` starts spending, and only after the user said so in this conversation.

The server always keeps audience expansion and the Audience Network off, excludes the exclusion list, and only touches the Letterdrop Signals campaign group; do not promise otherwise.`;

const WORKSPACES_SECTION = `## Workspaces

- \`list_workspaces\` names the workspaces this sign-in can see and flags the active one. Every other tool reads the active workspace, so check it before reporting numbers to a user who has more than one.
- \`set_active_workspace\` switches the active workspace to an id from \`list_workspaces\`, without signing in again. When the user asks about a different workspace, switch first and say which workspace the answer comes from, rather than reporting the wrong workspace's numbers. The switch lasts until the user switches again or signs in again.`;

const SETUP_SECTION = `## Setting up a new workspace

Use this when the user asks to set up Letterdrop, finish onboarding, or choose where leads go. Take one step at a time and ask the user for every answer: never guess a competitor, a destination, a webhook URL or a CRM field.

1. \`get_setup_status\` first, and again after every change. Work the \`todo\` steps in order, one call at a time. It names the workspace (\`workspace_name\`, \`workspace_id\`): say which one you are setting up, and if the user has more than one, check \`list_workspaces\` first.
2. A step with \`needs_person: true\` is a browser sign-in (the CRM, Slack, the ad platform) that only a person can do. Give the user the step's link (\`connect_url\`, or \`setup_url\` on some workspaces) and \`next_step\`, wait until they say it is done, then check the status again. For Slack and the CRM the step also names \`create_sign_in_link\`: ask which CRM the user has (HubSpot or Salesforce, and whether Salesforce is a sandbox), then give them its \`sign_in_url\`, which opens that system's sign-in directly and brings them back to Letterdrop. Give that link to the user only, and ask for a new one if it has expired. Never ask for a password or a token.
3. Buyer filters and the who-we-sell-to answer: draft them from the company's website and what the user tells you, show the draft, then save with \`update_knowledge_base_buyer_filters\` and \`update_knowledge_base_company_context\`.
4. Competitors, the roles to track and where leads go: \`update_setup\`. Competitors are website domains, never the user's own company. Ask which roles to track: with none chosen, every standard role is tracked (account executives, sales engineers, sales leaders, customer success), so say so. For a webhook, tell the user the URL will receive three kinds of row once setup finishes (\`include: ["sample_lead"]\` shows each). For Slack, read the channels with \`get_setup_status\` (\`include: ["slack_channels"]\`) and let the user pick one. For a CRM, ask which record to write (contact or lead) and who should own it.
5. When a CRM is linked, read \`include: ["crm_fields", "customer_field"]\`. Show the Letterdrop fields that do not exist yet, let the user choose which to create, and send exactly those names to \`create_crm_fields\`. Ask which company field marks a customer before \`set_customer_field\`. Both change how the CRM is used, so get a yes first.
6. \`finish_setup\` without \`confirm\` returns the summary. Show it with the workspace's name, say what finishing does (monitoring turns on and invitations to the tracked people at competitors start on the professional network), and only after a yes call it with \`confirm: true\` and the summary's \`workspace_id\`. If it answers that the workspace changed, start again from the status.
7. Check the lead format: \`get_setup_status\` with \`include: ["sample_lead"]\` shows exactly what a delivered lead looks like, and \`send_test_lead\` sends one sample to the destination. Compare what arrived with the sample. A webhook test never carries the workspace's key (\`placeholder_key: true\`), so an endpoint that checks the key refuses the test while real leads go through: say that, do not call the destination broken.
8. End with a summary: what was set, what a person still has to do (with the links), and anything that was refused and why.

If a tool answers that this sign-in cannot edit workspace settings, stop and ask the user to have a workspace admin run the setup. If the plan does not include a competitor or a CRM destination, say so and point the user at their Letterdrop contact instead of trying another way.`;

// Sent at initialize after the four jobs, for clients that never open the
// playbook: the setup status then leads the agent step by step.
const SETUP_POINTER = `## Setting up a workspace

When the user asks to set up Letterdrop or finish onboarding, call \`get_setup_status\` first and work its \`todo\` steps in order. It names the tool for each step you can do and gives the link for each step a person must do in the browser; for Slack and the CRM, \`create_sign_in_link\` gives a direct sign-in link to hand the user. Ask the user for every answer, including which CRM fields to create, and get an explicit yes before \`finish_setup\` with \`confirm: true\` (it also takes the \`workspace_id\` the user agreed to), \`create_crm_fields\`, \`set_customer_field\` or \`send_test_lead\`.`;

/** The server's \`instructions\`: what the data is for, then how setup starts. */
export const SERVER_INSTRUCTIONS = [WHAT_TO_DO_SECTION, SETUP_POINTER].join(
  "\n\n"
);

/**
 * The playbook for this server: the competitor accounts tools, target
 * accounts, vendors in your category, the Knowledge Base, activity toward the
 * workspace's own team, workflows, workspace setup, and the workspace it is
 * all read from.
 *
 * It names only tools this server registers — guidance that points a client at
 * a tool it was never offered is worse than none. A test enforces that.
 */
export const LETTERDROP_ORCHESTRATION_PLAYBOOK = [
  `# Letterdrop Competitor Signals Playbook

Use this playbook when answering questions about which accounts are in a competitor's sales cycle, who at those accounts to reach, what changed, what Letterdrop is worth, and what the CRM says about them.

This connector cannot message the workspace's prospects and it cannot create or run outreach sequences. When a user asks for those, say so plainly and hand back the recommendation instead of attempting it. It can read how a workflow treated a person but cannot change a workflow. Its writes stay inside Letterdrop (an account's claim or dismissal, the target account list, the Knowledge Base, the setup answers, and which of the user's workspaces it reads), with two exceptions. The ads tools create draft campaigns in the workspace's own ad account. The setup tools can create Letterdrop's fields in the workspace's CRM, send one sample lead to the workspace's own Slack, CRM or webhook, and turn monitoring on, which starts invitations on the professional network to the tracked people at competitors exactly as finishing setup in the app does. Each of those needs the user's yes in this conversation first.`,
  WHAT_TO_DO_SECTION,
  `## Core rules

1. Pick the tool by the job (below). \`prioritize_accounts\`, \`whats_changed\`, \`get_roi_report\` and \`get_account_brief\` already do the reasoning on the server; repeat what they say rather than recomputing it.
2. Ask only the missing high-impact question. Do not ask for anything a tool call can answer, but do stop to clarify a choice that materially changes the result.
3. Say what is absent. A blank field usually means a specific thing — no plan allocated, no claim made, no window observed — and inventing a value for it is worse than reporting the blank.
4. Confirm every write with the user before calling it.`,
  COMPETITOR_TASKS_SECTION,
  PEOPLE_SECTION,
  TARGET_ACCOUNTS_SECTION,
  BUYER_FILTERS_SECTION,
  TEAM_ACTIVITY_AND_WORKFLOWS_SECTION,
  ADS_SECTION,
  SETUP_SECTION,
  WORKSPACES_SECTION
].join("\n\n");
