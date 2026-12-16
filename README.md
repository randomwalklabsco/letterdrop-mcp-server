# Letterdrop MCP server

With Letterdrop, you can ask questions in natural language and get back structured data about the companies evaluating your competitors, the people involved, and what your CRM already says about them. Behind the scenes, your AI assistant calls the Letterdrop API on your behalf, scoped to the workspace you sign in to.

Use it to:

- Prioritize accounts: rank the companies to work this week by competitor signal and timing, with why now and who to contact.
- Brief an account: signals, buying committee, outreach history and CRM deal state in one call.
- Track changes: see which accounts moved since a date.
- Report impact: deals, meetings, pipeline and win rate from competitor signals.
- Build audiences: export an ad audience or contact list as a CSV link.
- Manage targeting: target accounts, buyer filters and your company description.
- See engagement with your own team's content, and how a lead moved through a workflow.

Signals support prioritization; they don't guarantee a live deal or purchase.

## Connect

- **Server URL:** `https://mcp.letterdrop.com/mcp`
- **Claude:** add Letterdrop from Claude's connector directory.
- **ChatGPT:** add Letterdrop from the ChatGPT plugin directory.
- Sign in with your Letterdrop account over OAuth and pick a workspace. There is no API key to paste.

Every tool is a thin layer over the published [Letterdrop API v2](https://docs.letterdrop.com) (`/api/v2/*`): the server calls nothing else.

## Tools

| Tool                                    | Access | API v2                                                                                           | What it does                                                                                                            |
| --------------------------------------- | ------ | ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------- |
| `describe_fields`                       | read   | `GET /fields`                                                                                    | Every field of an object and the values this workspace uses: competitors, stages, owners, custom CRM fields.            |
| `find_accounts`                         | read   | `GET /accounts`, `/accounts/lookup`                                                              | Filtered search over the competitor accounts table, compact rows with `work_status`.                                    |
| `prioritize_accounts`                   | read   | `GET /accounts`                                                                                  | Who to reach today, ranked, each with `why_now`, its triggers and up to three people; or a Nurture list or ad audience. |
| `get_account_brief`                     | read   | `GET /accounts/{id}` and its `/outreach`, `/opportunities`, `/buying-committee`, `/job-postings` | Everything about one account: summary, dated timeline, people, outreach, opportunities and job postings.                |
| `whats_changed`                         | read   | `GET /accounts`                                                                                  | New accounts and signals, outreach, replies, meetings, opportunities and wins/losses in a date window.                  |
| `get_roi_report`                        | read   | `GET /analytics/*`, `/accounts`                                                                  | Sourced and influenced meetings, pipeline and wins for a period, win rate with sample sizes, and caveats.               |
| `export_audience`                       | read   | `GET /accounts/export`                                                                           | A domain or company page list as a CSV link, with a 10-row preview. Contact lists are not exportable yet.               |
| `update_account`                        | write  | `POST /accounts/{id}/actions`                                                                    | Claim, unclaim, dismiss, undismiss or confirm an account, in Letterdrop only (never the CRM).                           |
| `list_target_accounts`                  | read   | `GET /target-accounts`                                                                           | The companies on the Target Accounts page.                                                                              |
| `add_target_accounts`                   | write  | `POST /target-accounts`                                                                          | Add companies by domain; an existing account is updated, not duplicated.                                                |
| `remove_target_accounts`                | write  | `DELETE /target-accounts`                                                                        | Remove companies by id or domain; CRM-synced accounts are skipped.                                                      |
| `get_target_account_job_changes`        | read   | `GET /target-accounts/job-changes`                                                               | People who recently joined or were promoted at a target account.                                                        |
| `list_vendors`                          | read   | `GET /vendors`                                                                                   | The vendors in your category (competitors) this workspace tracks.                                                       |
| `get_knowledge_base_buyer_filters`      | read   | `GET /buyer-filters`                                                                             | The workspace's buyer definition: company filters and the decision-maker, end-user and full-buying-committee tabs.      |
| `update_knowledge_base_buyer_filters`   | write  | `PUT /buyer-filters`                                                                             | Updates that definition; each list sent replaces the stored list, lists left out are kept.                              |
| `get_knowledge_base_company_context`    | read   | `GET /company-context`                                                                           | What the workspace's company does and who it sells to.                                                                  |
| `update_knowledge_base_company_context` | write  | `PUT /company-context`                                                                           | Replaces that text.                                                                                                     |
| `get_activity_leads`                    | read   | `GET /engagements`                                                                               | People showing activity on your own team's content and profiles.                                                        |
| `get_workflow`                          | read   | `GET /workflows/{id}`                                                                            | One workflow's steps in order (source, filters, actions), without their settings.                                       |
| `get_workflow_lead_execution`           | read   | `GET /workflows/{id}/runs/lookup`                                                                | How one person moved through a workflow: each step's status and the reason it passed, failed or was skipped.            |
| `get_public_profile`                    | read   | `GET /public-profiles/lookup`                                                                    | Anyone's public profile from their profile URL, and their content from the last 90 days.                                |
| `list_workspaces`                       | read   | `GET /workspaces`                                                                                | The workspaces this connection can see, with the active one flagged.                                                    |
| `set_active_workspace`                  | write  | `PUT /workspaces/active`                                                                         | Switches which workspace the other tools read, without reconnecting.                                                    |

Every tool carries a `title` and the `readOnlyHint`, `destructiveHint`, `idempotentHint` and `openWorldHint` annotations. `openWorldHint` is false on every tool but `get_public_profile`: the others act only on the caller's own Letterdrop workspace, while `get_public_profile` reads public data about a person the caller names. `update_account`, `remove_target_accounts` and the two Knowledge Base updates are marked destructive, because they remove or replace stored data (a claim can replace a teammate's claim).

The server also publishes one prompt and one resource (`letterdrop://guides/orchestration-playbook`) explaining how to use these tools together.

## Data sources

Account-level signals come from public business information such as RFPs and procurement documents, 10-Ks, job postings, DNS records, subprocessor lists, press releases, news, and public social posts indexed by search engines. Business contact details (work email, business or direct-dial phone) come from our licensed providers, Exa and Blitz. CRM data comes from the CRM you connect.

## Privacy

We return business contact details only, never home addresses or personal contact details. We rely on legitimate interests under GDPR Article 6(1)(f) for our market data and act as processor for your CRM data. Anyone can request access, correction, or deletion of their information, or object to its use, by emailing privacy@letterdrop.com. See https://letterdrop.com/privacy.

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
- `mcp.write`: also allows the write tools (`update_account`, `add_target_accounts`, `remove_target_accounts`, `update_knowledge_base_buyer_filters`, `update_knowledge_base_company_context`, `set_active_workspace`)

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
