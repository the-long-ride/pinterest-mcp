# Architecture and lint rules

One JavaScript (ESM) workspace: `bin/` is the CLI, `src/` the server.

```text
bin/pinterest-mcp -> auth, server, version
server            -> auth, tools, version
tools             -> catalog-read, catalog-write, compact, pinterest, summaries
summaries         -> catalog-schemas, compact
catalog-*         -> catalog-schemas
auth              -> credential-store, oauth-callback
auth, credential-store, oauth-callback, pinterest -> auth-common
```

| ID | Rule | Pass | Fail |
|---|---|---|---|
| ARCH-001 | Import only the local modules shown above. In particular, `tools`, `catalog-*` and `pinterest` must not import `auth` or `credential-store`: login, logout and stored tokens are never reachable from an MCP tool. `server` passes in `getAccessToken` instead. | `server.mjs` imports `auth.mjs` | `tools.mjs` imports `auth.mjs` |
| ARCH-002 | Every module in `bin/` and `src/` is listed in the checker. | New module added to `ALLOWED` | Unlisted or missing module |

Checker: `scripts/architecture-lint.mjs`, run with `npm run lint:architecture`. Update the `ALLOWED` map and this page together.

Review only (not checked by a tool): every message in an `AuthError` is shown to users, so it must never contain secrets, file paths or upstream response bodies.

## Commands

| Command | Checks |
|---|---|
| `npm run format:check` | Prettier (Markdown excluded) |
| `npm run lint:source` | No `eval` or shell `exec` |
| `npm run lint:loc` | 350 lines per `.mjs` file, no compressed lines; needs a Git repository |
| `npm run lint:dup` | At most 3% duplicated lines |
| `npm run lint:unused` | Unused imports, variables and private functions (oxlint) |
| `npm run lint:dead` | Unused files, exports and dependencies (Knip) |
| `npm run lint:architecture` | Rules above |
| `npm run lint` | All `lint:*` checks |
| `npm run test:scripts` | Tests that the checks above really fail when they should |
| `npm run test:coverage` | 90% lines, statements, functions and branches |

CI runs all of these in `.github/workflows/quality-gate.yml`; require its `gate` job before merging. If a file passes its line limit, split it by responsibility rather than raising the limit.
