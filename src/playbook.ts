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

1. \`ads_status\` first. If \`campaigns_allowed\` is false, give the user \`next_step\` (re-link ads in Letterdrop) and stop. If only \`image_ads_allowed\` is false and the user wants an image ad, give them \`connection.image_ads_note\` and stop; message ads still work. When \`ready_for_campaigns\` is false, \`blockers\` say what's missing and \`next_step\` how to fix it.
2. \`ads_sync_audience\` puts the Letterdrop audience (\`sell_now\` by default, or \`marketing\`) and the exclusion list (customers, open deals, competitors) into the ad account. When the user wants another list (one priority, one vendor, a region, a deal stage), pass \`custom_audience\` with a \`name\` and the \`filters\`, agreed with the user first, then give its \`audience_id\` to \`ads_create_campaign\`; \`ads_status\` lists the ones there are. The ad platform takes up to 48 hours to match a new list; until \`ready\` is true, say so and come back later rather than retrying.
3. \`ads_create_campaign\` once per campaign: \`display\` (single image, website visits), \`message\` (message ad with a lead form) and \`conversation\` (a message with reply buttons leading to more messages, a website or a lead form; ask which \`goal\` it has: \`leads\` (a lead form button), \`website_visits\`, \`brand_awareness\`, \`engagement\` or \`website_conversions\`). Suggest \`message\` for one call to action and \`conversation\` when people should pick a path or the goal isn't leads. Confirm the daily budget (at least 10) and whether they want a \`total_budget\` with the user. Targeting takes names (\`seniorities\` such as "Director", \`job_functions\` such as "Sales"); with neither, the Knowledge Base's buyers are used as seniorities and job functions: always tell the user what \`targeting\` shows. Pass \`use_buyer_titles: true\` (or \`job_titles\`) only when the user asks to target the buyer titles, without seniorities or job functions (the ad platform can't combine them), and show them \`targeting.job_titles\`. A message or lead-goal conversation campaign first checks the linked member can publish lead forms: on \`lead_form_cannot_publish\`, give the user its \`fix\`. Pass on any \`warnings\`, above all one saying the campaign reaches everyone at the companies. For \`message\` and \`conversation\`, ask who should send it and pass \`sender\`. If \`sender.approved\` is false, the draft campaign is still made: give the user \`sender.campaign_manager_url\` and the steps in \`sender.note\` to request the sender, and add the ad once they've approved. \`audience_too_small\` means the facets cut the audience under the platform's 300 minimum: drop or widen a facet.
4. \`ads_add_ad\` with the copy the user approved. A message ad uses the sender named in step 3 unless you pass another \`sender\` (name, profile link or person URN); the platform must have approved them for the ad account. On \`sender_not_found\`, show the known senders and members and ask again. On \`sender_not_approved\`, give the user the link, the steps and the \`ad_details\` it returns. The lead form needs a privacy policy URL and a thank-you page: suggest the ones in \`ads_status\` \`lead_form_links\` (or search the web for the company's privacy policy when there are none) and have the user confirm or change them every time. For a conversation ad, draft the whole message tree with the user and show it as an outline (each message, its buttons and where each leads) before calling: once made it can't be changed or deleted. The platform adds a "Not interested" button to the first message itself. On \`invalid_conversation\`, fix every listed problem and show the tree again.
5. Before turning a campaign on, offer \`ads_send_test\` on a message or conversation ad: the ad platform sends the test only to the person who connected the ad account (\`sent_to\`), so tell the user who will get it. Bidding is automated unless the user wants a fixed bid (\`bid_strategy: "manual"\`, \`bid_amount\`); pass on any \`warnings\` about the bid.
6. Everything is a draft. Only \`ads_update_campaign\` with \`status: "ACTIVE"\` and \`confirm: true\` starts spending, and only after the user said so in this conversation. A new budget or bid on a campaign that is already on needs \`confirm: true\` too, after the user agreed to the new value. Check \`ads_status\` \`ready_to_activate\` first: while the exclusion list is still matching, turning on is refused (\`exclusions_not_ready\`). Turning on also turns on the campaign's draft ads, which the ad platform reviews before they serve.
7. \`ads_status\` shows each campaign's budgets, dates, bid and \`targeting\`; \`ads_update_campaign\` changes them (targeting with \`targeting_mode\` replace or add). If \`live_without_exclusions\` lists campaigns, tell the user they can reach customers and open deals now and offer to pause them. If \`ads_add_ad\` returns \`lead_form_cannot_publish\`, or turning a campaign on returns \`lead_form_fix\`, give the user the fix; \`ads_cleanup_lead_forms\` lists and, once the user agrees, archives lead forms no ad uses (published ones only when named in \`form_ids\`).
8. To change an ad later, \`ads_status\` with \`include_ads: true\` lists each campaign's ads. \`ads_update_ad\` edits a draft message ad and replaces one that is past draft (say so to the user; a live one needs \`confirm: true\`). \`ads_remove_ad\` pauses, resumes, archives or removes an ad, after the user confirms. If the user edits a message ad in the ad platform's campaign manager and Save stays off, tell them to type any link (the company's website) in the call-to-action landing page URL box: an ad with a lead form doesn't use it, and its button still opens the form.
9. \`ads_results\` shows how the Letterdrop Signals campaigns are doing: spend, impressions and clicks, and for message and conversation campaigns sends, opens and leads (default: the last 30 days).

The server always keeps audience expansion and the Audience Network off, excludes the exclusion list, and only touches the Letterdrop Signals campaign group; do not promise otherwise.`;

const WORKSPACES_SECTION = `## Workspaces

- \`list_workspaces\` names the workspaces this sign-in can see and flags the active one. Every other tool reads the active workspace, so check it before reporting numbers to a user who has more than one.
- \`set_active_workspace\` switches the active workspace to an id from \`list_workspaces\`, without signing in again. When the user asks about a different workspace, switch first and say which workspace the answer comes from, rather than reporting the wrong workspace's numbers. The switch lasts until the user switches again or signs in again.`;

/**
 * The playbook for this server: the competitor accounts tools, target
 * accounts, vendors in your category, the Knowledge Base, activity toward the
 * workspace's own team, workflows, and the workspace it is all read from.
 *
 * It names only tools this server registers — guidance that points a client at
 * a tool it was never offered is worse than none. A test enforces that.
 */
export const LETTERDROP_ORCHESTRATION_PLAYBOOK = [
  `# Letterdrop Competitor Signals Playbook

Use this playbook when answering questions about which accounts are in a competitor's sales cycle, who at those accounts to reach, what changed, what Letterdrop is worth, and what the CRM says about them.

This connector cannot send email, direct messages or outreach sequences on the workspace's behalf. When a user asks for those, say so plainly and hand back the recommendation instead of attempting it. It can read how a workflow treated a person but cannot change a workflow. Its writes stay inside Letterdrop (an account's claim or dismissal, the target account list, the Knowledge Base, and which of the user's workspaces it reads), except the ads tools, which upload company lists and create draft campaigns and ads (message ads included) in the workspace's own ad account, and turn a campaign on only after the user confirms.`,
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
  WORKSPACES_SECTION
].join("\n\n");
