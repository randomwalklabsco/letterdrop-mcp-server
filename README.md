# letterdrop-mcp-server

A [Model Context Protocol](https://modelcontextprotocol.io) server for Letterdrop **competitor signals**. It lets an AI assistant find the accounts that are in a competitor's sales cycle, decide who to reach today and why, see what changed, report what Letterdrop is worth, and keep the workspace's target accounts and Knowledge Base up to date.

Every tool is a thin layer over the published [Letterdrop API v2](https://docs.letterdrop.com) (`/api/v2/*`): the server calls nothing else.

## Tools

| Tool                                    | Access | API v2                                                                                           | What it does                                                                                                                                                  |
| --------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `describe_fields`                       | read   | `GET /fields`                                                                                    | Every field of an object and the values this workspace uses: competitors, stages, owners, custom CRM fields.                                                  |
| `find_accounts`                         | read   | `GET /accounts`, `/accounts/lookup`                                                              | Filtered search over the competitor accounts table, compact rows with `work_status`.                                                                          |
| `prioritize_accounts`                   | read   | `GET /accounts`                                                                                  | Who to reach today, ranked, each with `why_now`, its triggers and up to three people; or a Nurture list or ad audience.                                       |
| `get_account_brief`                     | read   | `GET /accounts/{id}` and its `/outreach`, `/opportunities`, `/buying-committee`, `/job-postings` | Everything about one account: summary, dated timeline, people, outreach, opportunities and job postings.                                                      |
| `whats_changed`                         | read   | `GET /accounts`                                                                                  | New accounts and signals, outreach, replies, meetings, opportunities and wins/losses in a date window.                                                        |
| `get_roi_report`                        | read   | `GET /analytics/*`, `/accounts`                                                                  | Sourced and influenced meetings, pipeline and wins for a period, win rate with sample sizes, and caveats.                                                     |
| `export_audience`                       | read   | `GET /accounts/export`                                                                           | A domain or company page list as a CSV link, with a 10-row preview. Contact lists are not exportable yet.                                                     |
| `update_account`                        | write  | `POST /accounts/{id}/actions`                                                                    | Claim, unclaim, dismiss, undismiss or confirm an account, in Letterdrop only (never the CRM).                                                                 |
| `list_target_accounts`                  | read   | `GET /target-accounts`                                                                           | The companies on the Target Accounts page.                                                                                                                    |
| `add_target_accounts`                   | write  | `POST /target-accounts`                                                                          | Add companies by domain; an existing account is updated, not duplicated.                                                                                      |
| `remove_target_accounts`                | write  | `DELETE /target-accounts`                                                                        | Remove companies by id or domain; CRM-synced accounts are skipped.                                                                                            |
| `get_target_account_job_changes`        | read   | `GET /target-accounts/job-changes`                                                               | People who recently joined or were promoted at a target account.                                                                                              |
| `list_vendors`                          | read   | `GET /vendors`                                                                                   | The vendors in your category (competitors) this workspace tracks.                                                                                             |
| `get_knowledge_base_buyer_filters`      | read   | `GET /buyer-filters`                                                                             | The workspace's buyer definition: company filters and the decision-maker, end-user and full-buying-committee tabs.                                            |
| `update_knowledge_base_buyer_filters`   | write  | `PUT /buyer-filters`                                                                             | Updates that definition; each list sent replaces the stored list, lists left out are kept.                                                                    |
| `get_knowledge_base_company_context`    | read   | `GET /company-context`                                                                           | What the workspace's company does and who it sells to.                                                                                                        |
| `update_knowledge_base_company_context` | write  | `PUT /company-context`                                                                           | Replaces that text.                                                                                                                                           |
| `get_activity_leads`                    | read   | `GET /engagements`                                                                               | People showing activity on your own team's content and profiles.                                                                                              |
| `get_workflow`                          | read   | `GET /workflows/{id}`                                                                            | One workflow's steps in order (source, filters, actions), without their settings.                                                                             |
| `get_workflow_lead_execution`           | read   | `GET /workflows/{id}/runs/lookup`                                                                | How one person moved through a workflow: each step's status and the reason it passed, failed or was skipped.                                                  |
| `get_public_profile`                    | read   | `GET /public-profiles/lookup`                                                                    | Anyone's public profile from their profile URL, and their content from the last 90 days.                                                                      |
| `list_workspaces`                       | read   | `GET /workspaces`                                                                                | The workspaces this connection can see, with the active one flagged.                                                                                          |
| `set_active_workspace`                  | write  | `PUT /workspaces/active`                                                                         | Switches which workspace the other tools read, without reconnecting.                                                                                          |
| `ads_status`                            | read   | `GET /ads/status`                                                                                | The ads connection, ad accounts, the Letterdrop audiences in the ad account, the Letterdrop Signals campaigns and possible message senders.                   |
| `ads_sync_audience`                     | write  | `POST /ads/audience`                                                                             | Puts the Letterdrop audience and the exclusion list (customers, open deals, competitors) into the ad account; a rerun changes nothing.                        |
| `ads_create_campaign`                   | write  | `POST /ads/campaigns`                                                                            | A DRAFT display or message campaign on that audience, exclusions applied, expansion and Audience Network off; refused under 300 members or a budget under 10. |
| `ads_add_ad`                            | write  | `POST /ads/campaigns/{id}/ads`                                                                   | A DRAFT image ad posted as the company page, or a message ad with a lead form.                                                                                |
| `ads_update_campaign`                   | write  | `PATCH /ads/campaigns/{id}`                                                                      | Changes the daily budget, or turns the campaign on (needs `confirm: true`) or off.                                                                            |

Every tool carries a `title` and the `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint` annotations. `openWorldHint` is false on every tool but `get_public_profile`: the others act only on the caller's own Letterdrop workspace, while `get_public_profile` reads public data about a person the caller names. `update_account`, `remove_target_accounts` and the two Knowledge Base updates are marked destructive, because they remove or replace stored data (a claim can replace a teammate's claim).

The server also publishes one prompt and one resource (`letterdrop://guides/orchestration-playbook`) explaining how to use these tools together.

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

## Data, sources and opt-out

### What it returns

Business contact details, for people at the accounts in your workspace: name,
job title, employer, company domain, public professional profile link, email
(consumer mailboxes such as Gmail are filtered out) and phone number as provided
by business-contact data providers (it may be a mobile number). The audience
export does not offer contact lists for now. Locations are the company's
headquarters city and country, never a person's own. It also returns your own
CRM records and your teammates' names and work email addresses.

`get_public_profile` also returns, for one profile URL the user supplies, that
person's public professional profile (name, title, about, job history,
education, skills, interests, projects, follower count, photo) and their public
professional content from the last 90 days. It works for people outside the
workspace too, and is read on request, one person at a time.

It never returns dates of birth, home addresses or a person's location. It does not look up new contact
details, contact anyone, or send email, messages or sequences.

### Where the data comes from

1. **Public business-context signals.** Public interactions on professional
   social networks that are directed at a competitor's company or its
   employees: a public reaction or comment on their post, a follow, or a
   connection. Letterdrop records the signal type, the competitor, the date and
   the person's public job title and employer — enough to tell that a company
   may be evaluating a competitor. It does not read private messages, track
   anyone off-platform or across the web, or collect anything outside a
   professional context.
2. **Public professional profiles and content.** For `get_public_profile`
   only: what a person has made public on their professional profile, and
   the content they published, shared or commented on publicly.
3. **Your own CRM.** Accounts, contacts, deals and activity your workspace has
   connected.
4. **Business-contact data providers.** Business email and phone for a
   contact, sourced from [DATA PROVIDERS].

### Legal basis

Letterdrop processes this business contact data on the basis of legitimate
interest in business-to-business sales and marketing (GDPR Art. 6(1)(f) and
its UK equivalent), limited to professional information and assessed against
the interests of the people concerned. For data from your CRM, Letterdrop acts
as your processor and you remain the controller.

### Notice to the people in this data

The people in this data are not Letterdrop users, so Letterdrop tells them
directly: it publishes a notice for people whose data it processes (GDPR
Art. 14) at [NOTICE URL]. The notice explains what is collected, from where,
why, for how long, and how to object.

### Opt out and removal

Anyone can ask to be removed. Use [OPT-OUT FORM URL] or email
[privacy@letterdrop.com]. Letterdrop deletes the person's data from every
workspace within 30 days and adds them to a suppression list, so they are not
collected again. Full details are in the
[privacy policy](https://letterdrop.com/privacy).

## Authentication

Clients authenticate with OAuth 2.1 (authorization code + PKCE S256, dynamic client registration). The authorization server is the Letterdrop API. This server forwards the bearer token to the API on every tool call. An unauthenticated `tools/call` gets a `401` with a `WWW-Authenticate` header that points at the protected-resource metadata. When the API refuses a token that was sent (expired or revoked), the tool result is an error whose `_meta["mcp/www_authenticate"]` carries the same challenge with `error="invalid_token"`, so the client can reconnect.

Scopes:

- `mcp.read`: every read tool
- `mcp.write`: also allows the write tools (`update_account`, `add_target_accounts`, `remove_target_accounts`, `update_knowledge_base_buyer_filters`, `update_knowledge_base_company_context`, `set_active_workspace`, and the `ads_*` writes)

A read-only grant never sees the write tools in `tools/list`, and a call is refused if made anyway. The Letterdrop API also checks scope on every request, and that API check is the real authorization.

## ChatGPT

To connect Letterdrop as a ChatGPT app or connector:

- **Server URL:** `https://mcp.letterdrop.com/mcp`
- **Authentication:** OAuth. ChatGPT registers itself through dynamic client registration and signs the user in with the authorization-code flow and PKCE (S256); nothing needs to be pasted in.
- **Domain verification:** set `OPENAI_APPS_CHALLENGE_TOKEN` (in Cloud Build, the `_OPENAI_APPS_CHALLENGE_TOKEN` substitution) to the token the OpenAI platform gives you. The server then answers `GET /.well-known/openai-apps-challenge` with it as plain text, and with `404` while it is unset.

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

## License

MIT
