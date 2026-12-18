# Rules for agents working in this repository

This is a public repository: the Letterdrop MCP server, listed in the Claude
connector directory and the ChatGPT plugin directory. Reviewers read this code
and the README, so they have to agree with each other.

## When you add, remove, rename or change a tool

Do all of this in the same pull request:

1. `src/tools/index.ts`: register it, give it a title, and put it in the
   right sets (`readOnlyToolNames`, `destructiveToolNames`,
   `idempotentWriteToolNames`, `openWorldToolNames`).
2. `README.md`:
   - add or update its row in the **Tools** table (tool, `read` or `write`,
     API v2 endpoint, what it does);
   - add a write tool to the `mcp.write` line under **Authentication**;
   - update the annotations paragraph if it is destructive or open-world;
   - update the "Use it to" bullets if it adds a new capability.
3. `test/catalog.test.mjs`: add it to the expected tool names.
4. `src/playbook.ts`: say when to use it.
5. Check every claim about what the connector cannot do ("does not send
   email…", "writes stay inside Letterdrop") in this README, the playbook and
   `src/catalog.ts`, and change any the new tool makes untrue.
6. Then open pull requests on the two plugin repositories,
   `randomwalklabsco/letterdrop-plugin` and
   `randomwalklabsco/letterdrop-plugin-chatgpt`, for their README **Tools**
   tables, their `skills/competitor-monitoring/SKILL.md`, and their listing
   text (`plugin.json`).

`test/readme-tools.test.mjs` fails when the README's Tools table or scope line
does not match the tools the server serves.

## Data, sources and opt-out

The "Data, sources and opt-out" section is the same text in this README and
both plugin READMEs. The `letterdrop-plugin` README is the source of truth:
change it there first and copy it here word for word. Never leave a
placeholder such as `[URL]` in it.

## Wording

- Tool names, titles, descriptions and the README use neutral words: no
  "LinkedIn", and no likes, comments, follows, posts or connections. Say
  "activity", "reaction", "reply", "content", "profile", "social network".
- No internal ticket ids (`GET-1234`), workspace ids, customer names or real
  people's emails in code, comments, tests or docs.

## Checks before a pull request

```bash
npm test
npm run format:check
```
