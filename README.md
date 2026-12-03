# letterdrop-mcp-server

A [Model Context Protocol](https://modelcontextprotocol.io) server for Letterdrop **competitor monitoring**. It lets an AI assistant find the accounts that are in a competitor's sales cycle, see who at those accounts is involved, and check what the CRM says about them.

## Tools

| Tool                                        | Access | What it does                                                                                                                                                                                                                                   |
| ------------------------------------------- | ------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `get_competitor_monitoring_table`           | read   | The full competitor monitoring table, one row per company: the contacts the signals came from, buying committee, recommended outreach, CRM deal fields, custom columns. Supports search, filters, sorting and pagination.                      |
| `get_competitor_monitoring_account_details` | read   | Everything known about one company: CRM outreach rollup, activity timeline, competitor signals, opportunities and the buying committee.                                                                                                        |
| `get_knowledge_base_buyer_filters`          | read   | The workspace's buyer definition: company size, industry and HQ-location filters, plus job-title keywords, seniorities and locations for the decision-maker, end-user and full-buying-committee tabs.                                          |
| `update_knowledge_base_buyer_filters`       | write  | Updates that buyer definition. Each list sent replaces the stored list, and lists left out are kept. Unknown company sizes, industries, seniorities or countries are rejected. Needs the `mcp.write` scope and a member who can edit settings. |
| `get_knowledge_base_company_context`        | read   | What the workspace's company does and who it sells to, from the Knowledge Base ("Company Details" and "Who do you sell to?").                                                                                             |
| `list_workspaces`                           | read   | The workspaces this connector can see, with the active one flagged.                                                                                                                                                                            |
| `set_active_workspace`                      | write  | Switches which workspace the other tools read, without reconnecting. Needs the `mcp.write` scope.                                                                                                                                              |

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

## Data, sources and opt-out

### What it returns

Business contact details only, for people at the accounts in your workspace:
name, job title, employer, company domain, public professional profile link,
business email (an address on the employer's domain; consumer mailboxes such as
Gmail are filtered out before anything is returned) and business or direct-dial
phone. Locations are the company's headquarters city and country, never a
person's own. It also returns your own CRM records and your teammates' names
and work email addresses.

It never returns personal email addresses, personal phone numbers, dates of
birth, home addresses or a person's location. It does not look up new contact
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
2. **Your own CRM.** Accounts, contacts, deals and activity your workspace has
   connected.
3. **Business-contact data providers.** Business email and phone for a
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

Clients authenticate with OAuth 2.1 (authorization code + PKCE S256, dynamic client registration). The authorization server is the Letterdrop API. This server forwards the bearer token to the API on every tool call. An unauthenticated `tools/call` gets a `401` with a `WWW-Authenticate` header that points at the protected-resource metadata.

Scopes:

- `mcp.read`: every read tool
- `mcp.write`: also allows `update_knowledge_base_buyer_filters`

A read-only grant never sees the write tool in `tools/list`, and the call is refused if made anyway. The Letterdrop API also checks scope on every request, and that API check is the real authorization.

## Configuration

Copy `.env.example` to `.env`.

| Variable                   | Default                      | Description                                                                |
| -------------------------- | ---------------------------- | -------------------------------------------------------------------------- |
| `LETTERBOX_API_URL`        | `https://api.letterdrop.com` | Letterdrop API base URL                                                    |
| `FRONTEND_URL`             | `https://app.letterdrop.com` | Allowed CORS origin                                                        |
| `MCP_SERVER_PORT` / `PORT` | `3002`                       | Listen port (`PORT` wins)                                                  |
| `MCP_PUBLIC_URL`           | derived from request         | Public origin published in OAuth metadata; set it in deployed environments |
| `MCP_OAUTH_ISSUER`         | `LETTERBOX_API_URL`          | OAuth issuer; must match the API's issuer                                  |
| `MCP_CORS_ORIGINS`         | –                            | Extra comma-separated CORS origins                                         |
| `NODE_ENV`                 | –                            | `development` allows `LETTERBOX_API_KEY` in place of a bearer token        |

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
gcloud builds submit --substitutions=_IMAGE_TAG=$(git rev-parse --short HEAD),_MCP_PUBLIC_URL=https://<public-host>
```

## License

MIT
