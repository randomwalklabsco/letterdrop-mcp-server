# Letterdrop MCP server

With Letterdrop, you can ask questions in natural language and get back structured data about the companies evaluating your competitors, the people involved, and what your CRM already says about them. Behind the scenes, your AI assistant calls the Letterdrop API on your behalf, scoped to the workspace you sign in to.

Use it to:

- Prioritize accounts: rank the companies to work this week by competitor signal and timing, with why now and who to contact.
- Brief an account: signals, buying committee, team structure (who likely reports to whom), outreach history and CRM deal state in one call.
- Track changes: see which accounts moved since a date.
- Report impact: deals, meetings, pipeline and win rate from competitor signals.
- Build audiences: export an ad audience or contact list as a CSV link.
- Manage targeting: target accounts, buyer filters and your company description.
- See engagement with your own team's content, and how a lead moved through a workflow.
- Run ads: sync your account lists to your connected ad account, create draft campaigns and ads, turn them on or off, and report their results.

Signals support prioritization; they don't guarantee a live deal or purchase.

## Connect

- **Server URL:** `https://mcp.letterdrop.com/mcp`
- **Claude:** add Letterdrop from Claude's connector directory.
- **ChatGPT:** add Letterdrop from the ChatGPT plugin directory.
- Sign in with your Letterdrop account over OAuth and pick a workspace. There is no API key to paste.

Every tool is a thin layer over the published [Letterdrop API v2](https://docs.letterdrop.com) (`/api/v2/*`): the server calls nothing else.

## Tools

| Tool                                    | Access | API v2                                                                                                         | What it does                                                                                                                         |
| --------------------------------------- | ------ | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| `describe_fields`                       | read   | `GET /fields`                                                                                                  | Every field of an object and the values this workspace uses: competitors, stages, owners, custom CRM fields.                         |
| `find_accounts`                         | read   | `GET /accounts`, `/accounts/lookup`                                                                            | Filtered search over the competitor accounts table, compact rows with `work_status`.                                                 |
| `prioritize_accounts`                   | read   | `GET /accounts`                                                                                                | Who to reach today, ranked, each with `why_now`, its triggers and up to three people; or a Nurture list or ad audience.              |
| `get_account_brief`                     | read   | `GET /accounts/{id}` and its `/outreach`, `/opportunities`, `/buying-committee`, `/job-postings`, `/org-chart` | Everything about one account: summary, dated timeline, people, outreach, opportunities, job postings and team structure (org chart). |
| `whats_changed`                         | read   | `GET /accounts`                                                                                                | New accounts and signals, outreach, replies, meetings, opportunities and wins/losses in a date window.                               |
| `get_roi_report`                        | read   | `GET /analytics/*`, `/accounts`                                                                                | Sourced and influenced meetings, pipeline and wins for a period, win rate with sample sizes, and caveats.                            |
| `export_audience`                       | read   | `GET /accounts/export`                                                                                         | A domain or company page list as a CSV link, with a 10-row preview. Contact lists are not exportable yet.                            |
| `update_account`                        | write  | `POST /accounts/{id}/actions`                                                                                  | Claim, unclaim, dismiss, undismiss or confirm an account, in Letterdrop only (never the CRM).                                        |
| `list_target_accounts`                  | read   | `GET /target-accounts`                                                                                         | The companies on the Target Accounts page.                                                                                           |
| `add_target_accounts`                   | write  | `POST /target-accounts`                                                                                        | Add companies by domain; an existing account is updated, not duplicated.                                                             |
| `remove_target_accounts`                | write  | `DELETE /target-accounts`                                                                                      | Remove companies by id or domain; CRM-synced accounts are skipped.                                                                   |
| `get_target_account_job_changes`        | read   | `GET /target-accounts/job-changes`                                                                             | People who recently joined or were promoted at a target account.                                                                     |
| `list_vendors`                          | read   | `GET /vendors`                                                                                                 | The vendors in your category (competitors) this workspace tracks.                                                                    |
| `get_knowledge_base_buyer_filters`      | read   | `GET /buyer-filters`                                                                                           | The workspace's buyer definition: company filters and the decision-maker, end-user and full-buying-committee tabs.                   |
| `update_knowledge_base_buyer_filters`   | write  | `PUT /buyer-filters`                                                                                           | Updates that definition; each list sent replaces the stored list, lists left out are kept.                                           |
| `get_knowledge_base_company_context`    | read   | `GET /company-context`                                                                                         | What the workspace's company does and who it sells to.                                                                               |
| `update_knowledge_base_company_context` | write  | `PUT /company-context`                                                                                         | Replaces that text.                                                                                                                  |
| `get_activity_leads`                    | read   | `GET /engagements`                                                                                             | People showing activity on your own team's content and profiles.                                                                     |
| `get_workflow`                          | read   | `GET /workflows/{id}`                                                                                          | One workflow's steps in order (source, filters, actions), without their settings.                                                    |
| `get_workflow_lead_execution`           | read   | `GET /workflows/{id}/runs/lookup`                                                                              | How one person moved through a workflow: each step's status and the reason it passed, failed or was skipped.                         |
| `get_public_profile`                    | read   | `GET /public-profiles/lookup`                                                                                  | Anyone's public profile from their profile URL, and their content from the last 90 days.                                             |
| `list_workspaces`                       | read   | `GET /workspaces`                                                                                              | The workspaces this sign-in can see, with the active one flagged.                                                                    |
| `set_active_workspace`                  | write  | `PUT /workspaces/active`                                                                                       | Switches which workspace the other tools read, without signing in again.                                                             |
| `ads_status`                            | read   | `GET /ads/status`                                                                                              | Where the ads setup stands: the linked ad account, audiences, campaigns and what blocks a new campaign.                              |
| `ads_results`                           | read   | `GET /ads/results`                                                                                             | Spend, impressions, clicks and leads for the Letterdrop campaigns, per campaign and in total.                                        |
| `ads_sync_audience`                     | write  | `POST /ads/audience`                                                                                           | Uploads the account list and the exclusion list (company names and domains, no people) to the ad account.                            |
| `ads_create_campaign`                   | write  | `POST /ads/campaigns`                                                                                          | Creates a draft campaign (image, message or conversation ad) aimed at the Letterdrop account list. Spends nothing.                   |
| `ads_add_ad`                            | write  | `POST /ads/campaigns/{id}/ads`                                                                                 | Adds a draft ad to that campaign, with a lead form when it has one. Spends nothing.                                                  |
| `ads_update_campaign`                   | write  | `PATCH /ads/campaigns/{id}`                                                                                    | Changes a campaign's daily budget, bid or dates, or turns it on (starts spending, after the user confirms) or off.                   |
| `ads_update_ad`                         | write  | `PATCH /ads/campaigns/{id}/ads/{ad_id}`                                                                        | Changes a message ad's text, sender or form button; an ad past draft is replaced (after the user confirms).                          |
| `ads_remove_ad`                         | write  | `POST /ads/campaigns/{id}/ads/{ad_id}/status`                                                                  | Pauses, resumes, archives or removes one ad, after the user confirms.                                                                |
| `ads_send_test`                         | write  | `POST /ads/campaigns/{id}/ads/{ad_id}/test`                                                                    | Sends a test of a draft message ad to the person who linked the ad account.                                                          |

Every tool carries a `title` and the `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint` annotations. `openWorldHint` is true on `get_public_profile`, which reads public data about a person the caller names, and on the `ads_*` tools, which act in the customer's connected ad account; every other tool acts only on the caller's own Letterdrop workspace. `update_account`, `remove_target_accounts`, the two Knowledge Base updates, `ads_update_campaign`, `ads_update_ad` and `ads_remove_ad` are marked destructive, because they remove or replace stored data (a claim can replace a teammate's claim), start and stop ad spend, or replace and remove ads.

The server also publishes one prompt and one resource (`letterdrop://guides/orchestration-playbook`) explaining how to use these tools together.

## Data, sources and opt-out

### What it returns

We return professional business-contact information associated with accounts
in the authorized workspace: name, job title, employer, company domain, public
professional profile URL, work email, and business or direct-dial phone when
available. We filter out consumer email domains such as Gmail. Location
information is limited to company headquarters city and country. We also
return the customer's own connected CRM records and its teammates' names and
work email addresses.

For activity involving our customer's team (`get_activity_leads`), we return
the interaction type and date, the content URL, the teammate or company page the
activity was directed at, and the text the person wrote when present. For a
workflow run (`get_workflow_lead_execution`), we return each step's outcome and
the person's professional business-contact details; workflow step details do
not include email addresses or phone numbers.

We do not collect home addresses, personal contact details, financial
information, government identifiers, or information about a person's private
life. We do not collect or infer sensitive categories such as health,
religion, political opinions, or trade-union membership; if we receive that
kind of information accidentally, we remove it. The MCP connector reads and
updates Letterdrop data in your workspace. It does not send email, direct
messages or sequences. Its ads tools work in the ad account you connect to
Letterdrop: they upload company lists (names and domains, no people), create
draft campaigns and ads, including message ads that the ad platform delivers
to people at the targeted companies, and turn campaigns on or off. A campaign
spends nothing until you confirm turning it on.

### Where the data comes from

1. We build account-level signals from public business information that may
   indicate vendor use or evaluation. Sources include RFPs and procurement
   documents, 10-Ks, job postings, DNS records, subprocessor lists and
   data-processing agreements, articles, press releases, news, podcasts, and
   public social posts indexed by search engines. We use Tavily, Parallel,
   Exa, and Firecrawl to discover and inspect public pages, and review public
   job boards such as Greenhouse and Ashby. We score these signals to
   prioritize accounts; they are probabilistic and do not by themselves prove
   a purchase is underway.
2. Your connected CRM. We process the accounts, contacts, deals, and activity
   your organization chooses to connect. We do not use one customer's CRM data
   to build records for other customers.
3. Professional contact information. Our licensed providers are Exa and Blitz.
   We may use FullEnrich for optional work-email enrichment. We do not use
   customer CRM data as a source for this market data.

### Legal basis, customer-data boundaries, retention, and security

For professional information in our market data, we determine the purposes
and means of processing and act as controller. We rely on legitimate
interests under GDPR Article 6(1)(f): operating our market-intelligence
service and helping customers understand their markets. We have documented a
balancing assessment and can provide a summary on request. For data a
customer sends from its CRM or another connected system, that customer
decides what is shared and why, and we act as processor. We use customer data
only to provide the service; we do not use it to build records for other
customers or train models that serve other customers. We retain market data
while it remains current and useful, check records periodically, and delete
records we can no longer verify. Connected-system data is retained according
to the customer's settings, and for 30 days after disconnection. We protect
data with encryption in transit and at rest, access controls, regular review,
and independent testing at least annually. We are SOC 2 Type II certified; our
report and bridge letter are available under NDA, and our DPA and
subprocessor list are available through our trust center.

### Notice to the people in this data

We publish our privacy notice at https://letterdrop.com/privacy. It explains
the information we handle, its sources and purposes, our retention practices,
the rights available to people whose professional information appears in our
market data, and how to contact us. We act as controller for this market
data; individuals may contact us directly at privacy@letterdrop.com.

### Opt out and removal

Anyone may request access, correction, deletion, or restriction of their
professional information, or object to its use, by emailing
privacy@letterdrop.com. We will remove the record from our market data and
customer results, notify customers who already received it, and action the
request within 30 days. Our privacy notice describes this process:
https://letterdrop.com/privacy.

## Endpoints

| Path                                                   | Purpose                                |
| ------------------------------------------------------ | -------------------------------------- |
| `POST /mcp`, `POST /`                                  | Streamable HTTP transport (JSON-RPC)   |
| `GET /mcp` + `POST /messages`                          | SSE transport                          |
| `GET /health`                                          | Health check                           |
| `GET /.well-known/oauth-protected-resource`, `.../mcp` | RFC 9728 protected-resource metadata   |
| `GET /.well-known/oauth-authorization-server`          | RFC 8414 authorization-server metadata |
| `GET /.well-known/openid-configuration`                | OpenID discovery                       |
| `GET /.well-known/openai-apps-challenge`               | OpenAI Apps domain verification        |

## Authentication

Clients authenticate with OAuth 2.1 (authorization code + PKCE S256, dynamic client registration). The authorization server is the Letterdrop API. This server forwards the bearer token to the API on every tool call. An unauthenticated `tools/call` gets a `401` with a `WWW-Authenticate` header that points at the protected-resource metadata. When the API refuses a token that was sent (expired or revoked), the tool result is an error whose `_meta["mcp/www_authenticate"]` carries the same challenge with `error="invalid_token"`, so the client can reconnect.

Scopes:

- `mcp.read`: every read tool
- `mcp.write`: also allows the write tools (`update_account`, `add_target_accounts`, `remove_target_accounts`, `update_knowledge_base_buyer_filters`, `update_knowledge_base_company_context`, `set_active_workspace`, `ads_sync_audience`, `ads_create_campaign`, `ads_add_ad`, `ads_update_campaign`, `ads_update_ad`, `ads_remove_ad`, `ads_send_test`)

A read-only grant never sees the write tools in `tools/list`, and a call is refused if made anyway. The Letterdrop API also checks scope on every request, and that API check is the real authorization.

## Configuration

Copy `.env.example` to `.env`.

| Variable                      | Default                      | Description                                                                           |
| ----------------------------- | ---------------------------- | ------------------------------------------------------------------------------------- |
| `LETTERBOX_API_URL`           | `https://api.letterdrop.com` | Letterdrop API base URL                                                               |
| `FRONTEND_URL`                | `https://app.letterdrop.com` | Allowed CORS origin                                                                   |
| `MCP_SERVER_PORT` / `PORT`    | `3002`                       | Listen port (`PORT` wins)                                                             |
| `MCP_PUBLIC_URL`              | derived from request         | Public origin published in OAuth metadata; set it in deployed environments            |
| `MCP_OAUTH_ISSUER`            | `LETTERBOX_API_URL`          | OAuth issuer; must match the API's issuer                                             |
| `MCP_CORS_ORIGINS`            | –                            | Extra comma-separated CORS origins                                                    |
| `OPENAI_APPS_CHALLENGE_TOKEN` | –                            | OpenAI Apps domain-verification token, served at `/.well-known/openai-apps-challenge` |
| `NODE_ENV`                    | –                            | `development` allows `LETTERBOX_API_KEY` in place of a bearer token                   |

## Development

Requires Node.js 20+.

```bash
npm install
npm run dev          # tsx watch on src/index.ts
npm run typecheck
npm test             # builds, then runs node --test test/*.test.mjs
npm run format:check
```

Try it with the MCP Inspector:

```bash
npx @modelcontextprotocol/inspector
# connect to http://localhost:3002/mcp
```

## Deployment

`Dockerfile` builds a production image that listens on port 3000. `cloudbuild.yaml` builds and pushes `gcr.io/$PROJECT_ID/letterdrop-mcp-server` and deploys the Cloud Run service `letterdrop-mcp-server`:

```bash
gcloud builds submit --substitutions=_IMAGE_TAG=$(git rev-parse --short HEAD),_MCP_PUBLIC_URL=https://<public-host>,_OPENAI_APPS_CHALLENGE_TOKEN=<token>
```

For OpenAI domain verification, set `_OPENAI_APPS_CHALLENGE_TOKEN` to the token the OpenAI platform gives you. The server then answers `GET /.well-known/openai-apps-challenge` with it as plain text, and with `404` while it is unset.

## License

MIT
