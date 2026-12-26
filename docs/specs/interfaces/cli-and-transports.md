---
schema_version: 1
id: "interface.cli-and-transports"
title: "CLI commands and transports"
kind: "interface"
status: "verified"
summary: "The pinterest-mcp CLI verbs, exit behavior, stdio transport, and the stateless loopback Streamable HTTP endpoint with its check order, limits and timeouts."
tags: ["cli", "stdio", "http", "mcp", "loopback", "bearer"]
source_paths: ["bin/pinterest-mcp.mjs", "src/server.mjs", "src/version.mjs", "test/cli.test.mjs", "test/transports.test.mjs", "test/helpers/auth-harness.mjs"]
related_specs: ["architecture.credentials", "feature.pinterest-tools", "architecture.quality-gate"]
last_doc_update_at: "2026-12-26T19:10:46Z"
last_verified_at: "2026-12-26T19:10:46Z"
last_verified_code_commit: "unavailable"
last_source_change_commit: "unavailable"
last_source_change_at: "unavailable"
source_fingerprint: "sha256:92a84aa068725fd1a585e0d8d11e313c84ad35900fe722b12d5d383d17ce857a"
---

# CLI commands and transports

## Purpose and boundaries
Defines what `bin/pinterest-mcp.mjs` accepts and prints, and the two MCP transports built in `src/server.mjs`: stdio and Streamable HTTP on loopback.

In scope: verb parsing, exit codes, stderr and stdout rules, HTTP request validation order, limits, timeouts, the stateless model, and related environment variables.

Out of scope: OAuth internals and the token record (`architecture.credentials`), tool names and schemas (`feature.pinterest-tools`). Not supported: legacy HTTP+SSE, OAuth discovery, dynamic registration, multi-user or public binding, session IDs, and stream resumption.

## Observable behavior
Argument rules: all arguments are checked before the verb is dispatched. Any argument other than `http --port N` (exactly two arguments) fails with "Unexpected arguments. Use --help." So `--help extra` fails. An unknown verb fails with "Unknown command. Use --help."

| Invocation | Behavior | Exit |
|---|---|---|
| no arguments, or `stdio` | MCP over stdin and stdout. No banner. Server closes when stdin ends; exit code not set in code (Inferred: 0). | Inferred 0 |
| `http [--port N]` | Listens on `127.0.0.1`. Prints `Listening on http://127.0.0.1:<port>/mcp` to stderr. Runs until SIGINT or SIGTERM. | 0 after signal |
| `login` | Runs OAuth login. Prints "Pinterest authorization saved locally." to stderr. | 0, or 1 on error |
| `logout` | Removes local record. Prints "Local stored credentials cleared." to stderr. | 0, or 1 on error |
| `--help`, `-h`, `help` | Help text to stdout. Starts with the package version. | 0 |
| `--version`, `-v` | Prints the package version and a newline to stdout. | 0 |

Errors: stderr gets `pinterest-mcp: <detail>`, and `process.exitCode = 1`. Nothing else is printed. Detail is chosen in this order:
1. Error code `EADDRINUSE` (in practice only `http`; a busy `login` callback port is reported as an `AuthError`): "Loopback port is already in use."
2. Verb `login` or `logout`: an `AuthError` message is shown as-is. Any other error becomes "Authorization command failed. Check app settings, local private storage and network access."
3. Message starts with `Set MCP_HTTP_TOKEN `, `Port must be `, `Unexpected arguments` or `Unknown command`: shown as-is.
4. Anything else: "Could not start MCP server."

Stdio: stdout carries only MCP JSON-RPC. Tools receive `getAccessToken` from `createPinterestServer`, which defaults to the local credential path. The transport caps messages at `maxBufferSize = BODY_LIMIT`. Closing stdin calls `server.close()`.

HTTP check order (`startHttp` then `handle`). The first failure wins. Error bodies are JSON-RPC envelopes `{"jsonrpc":"2.0","id":null,"error":{"code":-32000,"message":...}}` with `Content-Type: application/json`.
1. Host: exactly one `Host` header equal to `127.0.0.1:<bound port>` (on port 80, plain `127.0.0.1` is also accepted, because URL normalization drops the default port). Else 403 "Untrusted Host or Origin."
2. Origin: if present, exactly one, equal to `http://127.0.0.1:<bound port>`. Else 403 "Untrusted Host or Origin."
3. Path: exactly `/mcp`. Query strings are not allowed. Else 404 "Not found."
4. Auth: exactly one `Authorization` header starting `Bearer `, compared to `MCP_HTTP_TOKEN` with `timingSafeEqual`. Else 401 "Valid MCP bearer required." with `WWW-Authenticate: Bearer realm="local-pinterest-mcp"`. Unauthenticated requests get 401 whatever their method.
5. Method: only `POST`. Else 405 "Only POST is supported." with `Allow: POST`.
6. Media type: `application/json` (parameters allowed, case-insensitive). `Content-Encoding` absent or `identity`. Else 415 "Send uncompressed application/json."
7. Size: `Content-Length` above the limit gives 413 before reading. Otherwise streamed bytes above the limit give 413 "Request body too large."
8. JSON: UTF-8 decoded with `fatal: true`, then `JSON.parse`. Else 400 "Invalid JSON."
9. Shape: a non-null, non-array object. Else 400 "Expected one JSON-RPC message."
10. Dispatch: a new `McpServer` and `StreamableHTTPServerTransport` (`sessionIdGenerator: undefined`, `enableJsonResponse: true`) per request, closed when the response closes. Handler failure gives 500 "MCP request failed." If headers were already sent, the socket is destroyed.

Every response: `Cache-Control: no-store`, `X-Content-Type-Options: nosniff`. No CORS headers. Error responses set `Connection: close`, except the 400 responses.

Limits and timeouts (exact values from code):
- Body limit `BODY_LIMIT` = 1048576 bytes (1 MiB), for HTTP and stdio.
- `headersTimeout` 10000 ms; `requestTimeout` 30000 ms; `maxHeaderSize` 16384 bytes; `keepAliveTimeout` 5000 ms; `maxRequestsPerSocket` 200.
- Port (`parsePort`): `^(0|[1-9]\d{0,4})$` and at most 65535. `--port` overrides `MCP_HTTP_PORT`, which defaults to 3333. Port 0 binds an ephemeral port.
- `MCP_HTTP_TOKEN` must match `^[A-Za-z0-9_-]{32,512}$`. It must not equal `PINTEREST_ACCESS_TOKEN` or `PINTEREST_CLIENT_SECRET`. Otherwise startup fails before listening: "Set MCP_HTTP_TOKEN to an independent 32–512 character base64url secret. Do not use Pinterest credentials."
- Stop: the first SIGINT or SIGTERM calls `http.close()` and `closeAllConnections()`.

Statelessness: no session ID is issued (the client's `sessionId` stays undefined). `GET` and `DELETE` on `/mcp` get 405 after auth, so there is no standalone event stream. No resumption. Each POST gets its own server instance.

## Workflow
1. `bin` parses arguments and dispatches the verb.
2. stdio: `createPinterestServer` (default `getAccessToken` from `auth.mjs`) connects to stdio, then serves until stdin ends.
3. http: `parsePort`, validate `MCP_HTTP_TOKEN`, `listen(port, 127.0.0.1)`, announce on stderr, then wait for a signal.
4. Each HTTP request runs the check order above. Valid requests run through the SDK transport in JSON mode.
5. `login` and `logout` run the flows in `architecture.credentials`.
6. Any failure leaves exit code 1 with one stderr line.

## Code map
- `bin/pinterest-mcp.mjs` — verb parsing, the `help` and `version` text, the `http` branch with signal handling, the catch block that chooses the displayed message.
- `src/server.mjs` — `createPinterestServer()`, `startStdio()`, `startHttp()` (token, host, origin, method and body checks, timeouts), `handle` (inner request handler), `readRpc()` (size and JSON), `authorized()` (bearer compare), `parsePort()`, `fail()` (JSON-RPC error body), constant `BODY_LIMIT`.
- `src/version.mjs` — `version`, read from `package.json`.
- `test/cli.test.mjs` — help and version, bad arguments and ports, port in use, HTTP announcement, logout with nothing stored.
- `test/transports.test.mjs` — real stdio and HTTP round trips through the SDK client, the full check-order matrix, invalid HTTP tokens and ports.
- `test/helpers/auth-harness.mjs` — shared OAuth fixture options for CLI tests.

## Interfaces and data
- CLI: the verbs and exit codes above. Output: stdout only for help, version and the MCP stream; stderr for everything else.
- Environment: `MCP_HTTP_PORT` (default 3333), `MCP_HTTP_TOKEN` (required for http), `PINTEREST_ACCESS_TOKEN` and `PINTEREST_CLIENT_SECRET` (checked against the HTTP token). Credential variables are in `architecture.credentials`.
- Protocol: MCP over stdio (newline JSON-RPC, SDK framing) and over HTTP POST (JSON response). No data is stored by the server itself.

## Verification
- `test/cli.test.mjs` covers the verbs above. Port-in-use and invalid-argument cases assert exit code 1 and the message text.
- `test/transports.test.mjs` covers a real stdio SDK client, a real HTTP SDK client, every entry in the check-order matrix with expected statuses (401, 403, 404, 405, 415, 400, 413), the 202 response for `notifications/initialized`, and the token and port validation.
- Both files pass on Windows. Gaps (Inferred from the test files): no test of `SIGTERM`, the `requestTimeout` (30000 ms) or `headersTimeout` (10000 ms), `Connection: close` on each error, or the 500 path.

## Related documentation
- [Local Pinterest OAuth credentials](../architecture/credentials.md)
- [Pinterest tools](../features/pinterest-tools.md)
- [Quality gate](../architecture/quality-gate.md)
- Inline code, not linked: `docs/reference.md` (transport setup and HTTP trust model), `SECURITY.md` (HTTP boundaries).

## Known limitations and open questions
- Observed: `process.once` for SIGINT and SIGTERM. Inferred: a second signal then uses Node's default behavior.
- The version in the help text, `--version` and `McpServer` comes from `package.json` through `src/version.mjs`.
- Observed: `Connection: close` is set on 4xx errors except 400. The reason is not documented.
- Unknown: whether the SDK converts a stdio message over the 1 MiB limit into a JSON-RPC error, or closes the stream. The SDK was not read.
- Unknown: exact SDK response for notifications (202 with empty body is asserted by the test only).
- Inferred: SIGTERM is not delivered on Windows, so shutdown there depends on SIGINT or process termination.

<!-- BEGIN MANUAL NOTES -->
Maintainer rationale or hand-written clarifications.
<!-- END MANUAL NOTES -->
