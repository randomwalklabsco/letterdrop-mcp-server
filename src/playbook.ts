export const LETTERDROP_ORCHESTRATION_PROMPT_NAME =
  "letterdrop_orchestration_playbook";

export const LETTERDROP_ORCHESTRATION_RESOURCE_NAME =
  "letterdrop_orchestration_guide";

export const LETTERDROP_ORCHESTRATION_RESOURCE_URI =
  "letterdrop://guides/orchestration-playbook";

// The data is for exactly these four jobs. The same wording is on
// docs.letterdrop.com/what-to-do and in the public API spec, so change them
// together. Sent as the server's `instructions` too, which clients read at
// initialize even when they never open the playbook.
export const WHAT_TO_DO_SECTION = `## What to do with Letterdrop data (read this first)

Competitor-signal data is for exactly four jobs. Run them as written; do not invent other workflows, and do not build a scoring model.

1. **Reach out now** to High, Medium and Low priority prospects: \`get_competitor_monitoring_table\` with \`preset: "sell_now"\`, \`sort_field: "priority"\`. Contact people with \`contactBucket: "strong"\` (Strong fit) first, then \`"potential"\`; never \`"weak"\` (Do not contact). Use the channels \`recommendedChannels\` marks true.
2. **Market to** Nurture priority prospects (ads and automated campaigns, not 1:1 outreach): \`preset: "advertising_list"\`, \`priority: ["nurture"]\`.
3. **Alert the AE** on open deals where the buyer is also talking to a competitor: \`preset: "competitive_deals"\`. Tell \`dealOwnerEmail\` which competitor and who at the buyer; do not contact the buyer.
4. **Alert the CSM** on customers with competitor activity: \`outreach_status: ["existing_customer"]\`. Tell \`accountOwnerEmail\`; never send a customer prospecting outreach. A customer that signed in the last 90 days may be showing its own evaluation from before it bought; say so in the alert. Do not use \`preset: "customers_at_risk"\` for this job: it needs a closed-won deal in the CRM, so it misses customers known only from the CRM customer field.

Priority is the ranking. It already accounts for the signals, how many people are involved, recency, the cycle stage and CRM history, and sorting by priority orders each tier by Letterdrop's own confidence. Do not re-weight it, multiply it, or add points for stage, contact count or signal type. Stage explains why an account is flagged; it is not a ranking input. Customers and accounts with an open deal never go into an outreach or marketing list. If a result looks wrong, report it rather than working around it with rules of your own. Guide: https://docs.letterdrop.com/what-to-do

High, Medium and Low are urgent: in Letterdrop's validation study (https://letterdrop.com/data-validation) 29% of High, 23% of Medium and 11% of Low accounts were winnable deals, against about 3% for a typical target list. Accounts whose signals are all historic (\`hasOnlyHistoricInitialConnections\`, no dated signal) keep their priority: do not drop them or move them down for lack of a recent date; just do not describe those signals as recent.`;

const COMPETITOR_MONITORING_SECTION = `## Competitor monitoring and budgeted outreach

- Use \`get_competitor_monitoring_table\` when the user asks who to contact from competitor signals, what outreach is recommended, or for a table, CSV, spreadsheet, export, or report of those recommendations.
- Keep both \`contacts\` and \`buyingCommittee\` in the response. Each person can carry a \`recommendedAction\` allocated by the workspace's current weekly email, social-network, and call capacity plan.
- Read \`recommendedChannels.socialNetwork\`, \`.email\`, and \`.call\` for machine-readable channel flags. Do not parse the action label when the booleans are available.
- Those flags are channels, not addresses. The person's own contact details are \`workEmail\`, \`personalEmails\` and \`phone\`, which this workspace has already enriched; use them rather than enriching the person again, and read a blank as not found yet, not as having none.
- A blank \`recommendedAction\` means the current plan allocated no action to that contact or no current plan is available. Do not invent a recommendation, and do not treat the blank as evidence that the person is unreachable or unqualified.`;

/**
 * The playbook for this server: the competitor monitoring table, the
 * per-account drill-down, the buyer-filter definition behind the buying
 * committee, and the workspace it is all read from.
 *
 * It names only tools this server registers — guidance that points a client at
 * a tool it was never offered is worse than none. A test enforces that.
 */
export const LETTERDROP_ORCHESTRATION_PLAYBOOK = [
  `# Letterdrop Competitor Monitoring Playbook

Use this playbook when answering questions about which accounts are in a competitor's sales cycle, who at those accounts is involved, and what the CRM says about them.

This connector reads. It cannot contact anyone on the workspace's behalf and it cannot create or run outreach sequences. When a user asks for those, say so plainly and hand back the recommendation instead of attempting it. The two things it writes are the buyer-filter definition and which of the user's workspaces it reads.`,
  WHAT_TO_DO_SECTION,
  `## Core rules

1. Start from the table. \`get_competitor_monitoring_table\` answers almost every question at the account grain; reach for \`get_competitor_monitoring_account_details\` only once you have a company to drill into.
2. Ask only the missing high-impact question. Do not ask for anything a tool call can answer, but do stop to clarify a choice that materially changes the result.
3. Say what is absent. A blank field on these tools usually means a specific thing — no plan allocated, no claim made, no window observed — and inventing a value for it is worse than reporting the blank.`,
  `## Reading the table

- \`include\` decides both the shape and the cost. The default — \`contacts\`, \`custom_columns\`, \`buying_committee\` — is what table, CSV and report questions need. Add \`summary\` for the metric cards above the table, \`summary_details\` for the per-deal and per-meeting rows behind those cards, \`filter_options\` for the values a filter will accept, \`engagements\` for each contact's full signal history, \`profile_details\` for role and biography text.
- To retrieve the whole table, follow \`pagination.nextOffset\` until \`pagination.hasMore\` is false. Do not guess offsets and do not stop at the first page because it looked complete.
- \`coverage\` reports which contact groups the response actually carries. Check it before concluding that an account has no buying committee.
- Narrow with \`filters\` and \`search_term\` rather than by fetching everything and discarding rows — the filters run server-side, across every page, and your pagination does not.
- \`sort_field\` accepts \`priority\`, \`lastEngaged\` and \`dealDateCreated\`. Any other value is ignored rather than refused, so the result comes back in the default order.
- Call \`filter_options\` before offering a user a filter value you have not seen in the data. It lists the deal statuses, deal owners and tracked competitors this workspace actually has.`,
  `## Drilling into one account

- \`get_competitor_monitoring_account_details\` takes \`company_key\` (from the table, and the most reliable), \`company_domain\`, or \`company_name\`. A company that is not in the table returns \`found: false\` rather than an error.
- Read \`attributionVerdict\` at the top level, never the verdict inside \`crmOutreach.attribution\`. The top-level one is gated for the two cases the product refuses to claim on — an existing customer, and a signal too old to be usable — and the stored one is not.
- A meeting or deal whose attribution label is blank on an account that does have a verdict is gated, not unscored. Do not report it as unattributed.
- \`include\` narrows the response but barely changes the cost: any of \`outreach\`, \`activity\`, \`signals\` or \`opportunities\` runs the same underlying read. Asking for \`buying_committee\` alone is the only cheap call.
- \`activity_limit\` caps the timeline, newest first. \`totalActivities\` always reports the untruncated count, so say when you are looking at a slice.`,
  `## Buyer filters

- \`get_knowledge_base_buyer_filters\` returns the workspace's definition of a buyer: the company filters and three tabs of job-title keywords, seniorities and locations — decision makers, end users (individual contributors) and the Full Buying Committee. That definition is what decides who appears as a buying-committee member on the table's rows, so read it before explaining why someone is or is not in a committee.
- \`get_knowledge_base_company_context\` returns what the user's company does and who it sells to, from the Knowledge Base. Read it whenever you need their offer, for example to write outreach, instead of asking the user to describe their company.
- \`update_knowledge_base_buyer_filters\` edits that definition list by list: within each group you send, a list you include replaces the stored list and a list you leave out is kept. To add one keyword, read the current list and send it back with the addition. The Full Buying Committee tab is editable too, but send it only when the user is changing the committee — it is generated in the background, and a committee you send is kept as the user's edit. It is a write and it changes what every future read of the table returns, so confirm the exact change with the user first and tell them what it will affect.`,
  `## Workspaces

- \`list_workspaces\` names the workspaces this connection can see and flags the active one. Every other tool reads the active workspace, so check it before reporting numbers to a user who has more than one.
- \`set_active_workspace\` switches the active workspace to an id from \`list_workspaces\`, without reconnecting. When the user asks about a different workspace, switch first and say which workspace the answer comes from, rather than reporting the wrong workspace's numbers. The switch lasts until the user switches again or reconnects.`,
  COMPETITOR_MONITORING_SECTION
].join("\n\n");
