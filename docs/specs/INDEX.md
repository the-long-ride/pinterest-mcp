# Pinterest MCP specs

Local MCP server for one person's Pinterest account, using Pinterest API v5 over stdio or loopback HTTP. These specs map the code; when they disagree, the code is right.

## Using and running the server

- [CLI and transports](interfaces/cli-and-transports.md): commands, stdio, HTTP checks, status codes, ports, `MCP_HTTP_TOKEN`. Source: `bin/`, `src/server.mjs`.
- [Credentials](architecture/credentials.md): login, scopes, saved tokens, refresh, locking, logout, `AuthError`. Source: `src/auth*.mjs`, `src/credential-store.mjs`, `src/oauth-callback.mjs`.

## Pinterest operations

- [Pinterest tools](features/pinterest-tools.md): every tool, route, write and delete gate, validation, errors, paging, trimmed responses, `rank_pins`, `rank_boards`. Source: `src/tools.mjs`, `src/catalog-*.mjs`, `src/compact.mjs`, `src/summaries.mjs`, `src/pinterest.mjs`.
- [Video upload](workflows/video-upload.md): MP4 checks, signed upload, media status, creating a video Pin. Source: `src/pinterest.mjs`.

## Development

- [Quality gate](architecture/quality-gate.md): lint, duplication, import rules, coverage, CI, npm releases. Source: `scripts/`, `.github/workflows/`.
