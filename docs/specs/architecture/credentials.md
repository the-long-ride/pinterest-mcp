---
schema_version: 1
id: "architecture.credentials"
title: "Local Pinterest OAuth credentials"
kind: "architecture"
status: "verified"
summary: "Browser-based Pinterest OAuth login, private local token record (DPAPI on Windows), refresh under a cross-process lock, token precedence and logout."
tags: ["auth", "oauth", "credentials", "dpapi", "lock", "security"]
source_paths: ["bin/pinterest-mcp.mjs", "src/auth.mjs", "src/auth-common.mjs", "src/credential-store.mjs", "src/oauth-callback.mjs", "test/auth.test.mjs", "test/credential-store.test.mjs", "test/helpers/auth-harness.mjs"]
related_specs: ["interface.cli-and-transports", "feature.pinterest-tools", "architecture.quality-gate"]
last_doc_update_at: "2026-12-26T19:10:46Z"
last_verified_at: "2026-12-26T19:10:46Z"
last_verified_code_commit: "unavailable"
last_source_change_commit: "unavailable"
last_source_change_at: "unavailable"
source_fingerprint: "sha256:d8d56001239e1b8f611c39d7060f95885bb17efbc89467e4a03e7c957a58a034"
---

# Local Pinterest OAuth credentials

## Purpose and boundaries
Covers the local OAuth user-token lifecycle: browser login (`login`), the loopback callback, the token exchange, the private token record, refresh, logout, and the token that `getAccessToken` returns to the server.

In scope: `src/auth.mjs`, `src/credential-store.mjs`, `src/oauth-callback.mjs`, `src/auth-common.mjs`, and the `login`/`logout` branches of `bin/pinterest-mcp.mjs`.

Out of scope: Pinterest API calls, tool registration and the HTTP bearer (see `interface.cli-and-transports`), and the tool catalog (`feature.pinterest-tools`).

Boundary rule: `getAccessToken` is passed to `createPinterestServer` as a dependency. Tool modules must not import `auth` or `credential-store` (`docs/architecture-rules.md`, ARCH-001). Login, logout and stored tokens are not MCP tools.

Logout removes only the local record. It does not revoke the Pinterest grant (`logout`, `docs/reference.md`, `SECURITY.md`).

## Observable behavior
Token precedence in `getAccessToken`:
1. `PINTEREST_ACCESS_TOKEN` is defined, even as an empty string. It is returned if it passes `clean()` (no whitespace or control characters, at most 8192 characters). Otherwise: "PINTEREST_ACCESS_TOKEN is empty or malformed." No file is read and no refresh happens.
2. Otherwise the stored record is read. If none exists: "No Pinterest credentials. Run login, or set PINTEREST_ACCESS_TOKEN."
3. If `PINTEREST_CLIENT_ID` is set and differs from `record.client_id`: "Saved credentials belong to another Pinterest app. Run login again."
4. The record is usable while `expires_at > now + 60000` ms. The cached value is returned.
5. Otherwise the record is refreshed under the lock (see Workflow).

Login rules (`login`, `app`, `redirectFor`):
- `PINTEREST_CLIENT_ID` must be `clean()` and must not contain `:`. `PINTEREST_CLIENT_SECRET` must be `clean()`. Otherwise: "Set PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET for OAuth."
- Scopes come from `PINTEREST_SCOPES`, or `user_accounts:read,boards:read,pins:read` when the variable is undefined (`??`). The list is split on commas and whitespace and deduplicated. Each scope must match `^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$`. An empty value is invalid, not defaulted.
- The redirect URI defaults to `http://127.0.0.1:37891/callback`. It must be `http:`, host exactly `127.0.0.1`, with an explicit non-zero port, no credentials, query or fragment, and `URL.href` equal to the input. Otherwise: "Register an exact http://127.0.0.1:PORT/path ...".
- `state` is 32 random bytes, base64url-encoded.
- The authorization URL is `https://www.pinterest.com/oauth/` with `client_id`, `redirect_uri`, `response_type=code`, comma-joined `scope`, and `state`. The CLI prints it to stderr, or `onAuthorizationUrl` receives it.

## Workflow
1. `login`: validate app and scopes, then `ensureStore`.
2. `receiveCode` starts a loopback listener on the redirect host and port, then shows the URL.
3. Callback checks, in `receiveCode`, in this order. The first match wins:
   a. Not `GET`, Host header not equal to the redirect host, or path not equal to the redirect pathname, or already settled: 404 "Not found." Listener keeps waiting.
   b. Not exactly one `state` parameter, or not timing-safe equal to `state`: 400 "Invalid authorization state. Use the link from your terminal." Listener keeps waiting.
   c. `error` parameter present: 400 "Authorization was declined." The promise rejects with AuthError "...declined."
   d. Not exactly one `code`, or not `clean()`: 400 "Missing or invalid authorization code." Listener keeps waiting.
   e. 200 page "Authorization received...". The code is returned. The page is sent before the token exchange, so it does not confirm that the exchange succeeded.
   - No callback within `timeoutMs` (default 180000 ms): AuthError "Pinterest sign-in timed out. Run login again."
4. `exchange` POSTs to `https://api.pinterest.com/v5/oauth/token` with `grant_type=authorization_code`, `code`, `redirect_uri`, `continuous_refresh=true`. It uses Basic auth from `client_id:client_secret`, `redirect: 'error'`, and a 15000 ms timeout.
5. `withLock` then `save`. A failed exchange persists nothing.
6. Refresh (`getAccessToken`): under the lock, re-read the record. If it is usable now, return it. If `refresh_token` is absent: "Pinterest token expired. Run login again." Otherwise POST `grant_type=refresh_token`. If the response has no `refresh_token`, the previous one is kept.
7. `logout`: `ensureStore`, then under the lock remove `oauth.json` with `force`. Repeat calls succeed.

Storage (`config`, `ensureStore`, `readStored`, `save`):
- Directory: `PINTEREST_CONFIG_DIR` (must be absolute, else "PINTEREST_CONFIG_DIR must be an absolute private directory."). Otherwise Windows uses `LOCALAPPDATA` (fallback `~/AppData/Local`), and other platforms use `XDG_CONFIG_HOME` (fallback `~/.config`). The subdirectory is `pinterest-mcp`.
- Files: `oauth.json` (record), `oauth.lock` (lock directory), and a temporary `oauth-<24 hex>.tmp`.
- `ensureStore`: `mkdir` with mode 0700, recursive. The path must be a real directory (`lstat`). On non-Windows it must have no group or other mode bits and be owned by the process user. Otherwise: "OAuth storage must be a private, user-owned directory (0700 on Unix), not a link."
- `readStored`: missing file returns null. Otherwise `lstat` must show a regular file with `nlink === 1` and size at most 65536 bytes. On non-Windows it must also be private and owned by the process user. The file is opened with `O_NOFOLLOW` and `O_NONBLOCK` where available, then re-checked with `fstat`.
- Unix record: `{version:1, client_id, access_token, refresh_token|null, expires_at}`, plain JSON, owner-only permissions. It is not encrypted.
- Windows record: `{version:1, dpapi:<base64>}`. The inner JSON is protected by `dpapi('protect')`, which runs Windows PowerShell (`SystemRoot\System32\WindowsPowerShell\v1.0\powershell.exe`) with `ProtectedData` at CurrentUser scope. The payload goes through stdin, not argv. Timeout 15000 ms. Output limit 65536 characters. Any failure throws "Windows user credential protection failed..." There is no plaintext fallback.
- On read, the record must have `version === 1`, a `clean()` access token, a finite `expires_at`, a `clean()` `client_id`, and a null or `clean()` `refresh_token`. Otherwise: "Cannot read the saved Pinterest credentials. Run login again."
- `save`: write a temp file with flag `wx` and mode 0600, `writeFile`, `sync`, close, then `rename` over `oauth.json`. The temp file is removed in `finally`.

Locking (`withLock`): `mkdir oauth.lock` (mode 0700) is the lock. It retries every 100 ms and gives up after 30000 ms with "OAuth store is busy. If every Pinterest MCP process is stopped, remove the stale oauth.lock directory." The lock is released by `rmdir`. There is no PID or age-based stale detection. Callers re-read the record inside the lock. Used by `login` (exchange and save), refresh, and `logout`.

Token exchange errors (`exchange`): network failure: "Pinterest OAuth token endpoint was unreachable. Check network access." Non-2xx: "Pinterest OAuth request was not accepted (HTTP <status>). Check app settings or sign in again." Bad JSON: "Pinterest returned an invalid OAuth response." Validation failure: "Pinterest returned an incomplete OAuth response." Validation requires a `clean()` `access_token`, a finite `expires_in` above 0, `token_type` absent or `bearer` (case-insensitive), and a null or `clean()` `refresh_token`. `expires_at = now + expires_in * 1000`. Upstream bodies are never included in messages.

## Code map
- `src/auth.mjs` — `login()` (flow and scope checks), `getAccessToken()` (precedence, expiry skew, refresh under lock), `logout()`, `exchange()` (token POST and validation), `app()` (client check).
- `src/credential-store.mjs` — `config()` (directory resolution), `ensureStore()`, `readStored()` (checks, DPAPI unwrap), `save()` (temp, rename), `withLock()`, `dpapi()` (PowerShell DPAPI), `privateStat()`.
- `src/oauth-callback.mjs` — `redirectFor()` (exact loopback URI), `receiveCode()` (one-shot listener and callback checks).
- `src/auth-common.mjs` — `AuthError` (user-visible messages) and `clean()` (value check).
- `bin/pinterest-mcp.mjs` — `login` and `logout` verbs, and the catch block that picks the message shown.
- `test/auth.test.mjs`, `test/credential-store.test.mjs`, `test/helpers/auth-harness.mjs` — see Verification.

## Interfaces and data
- Environment: `PINTEREST_CLIENT_ID`, `PINTEREST_CLIENT_SECRET` (login and refresh), `PINTEREST_SCOPES`, `PINTEREST_REDIRECT_URI` (login), `PINTEREST_CONFIG_DIR`, `PINTEREST_ACCESS_TOKEN` (override), `LOCALAPPDATA`, `XDG_CONFIG_HOME`.
- Pinterest endpoints: authorize `https://www.pinterest.com/oauth/`; token `https://api.pinterest.com/v5/oauth/token`.
- Loopback listener: `127.0.0.1` on the redirect port, open until a valid code, a denial or the timeout. Headers: `Cache-Control: no-store`, `Referrer-Policy: no-referrer`, `Connection: close`.
- No MCP tool reads or writes credentials. Side effects are the record, the lock directory, and the temp file, all in the private directory.

## Verification
Tests (passing on Windows; the Unix-only permission test has not been run):
- `test/auth.test.mjs`: env override without disk write; authorize flow (exact redirect, scopes, state checks, 400/404 cases, cached bearer); one refresh for concurrent readers; one refresh across three Node processes; denial, timeout and failed endpoint persist nothing and leak no body; CLI login reports port-in-use; redirect and scope rejection; other-app token refused, logout idempotent; insecure mode, symlink and directory refused (skipped on Windows).
- `test/credential-store.test.mjs`: relative directory; malformed, wrong-version and invalid records; directory or oversize file path; expired record without refresh token; refresh keeps old refresh token; failed, non-JSON and incomplete responses; callback without code keeps waiting; failing URL presenter.

Gaps (Inferred from the test files): no test of the 30 s "OAuth store is busy" path; no test of `logout` while a lock is held; no test of Windows-specific ACL behavior; DPAPI is exercised only through `save`/`readStored` when run on Windows.

## Related documentation
- [CLI and transports](../interfaces/cli-and-transports.md)
- [Pinterest tools](../features/pinterest-tools.md)
- [Quality gate](quality-gate.md)
- Inline code, not linked: `docs/reference.md` (login steps, credential locations), `SECURITY.md` (credentials section), `docs/architecture-rules.md` (ARCH-001, AuthError review rule).

## Known limitations and open questions
- AuthError rule (observed): messages from `AuthError` are the only text shown to users for `login` and `logout`. Other errors show a generic message: "Authorization command failed. Check app settings, local private storage and network access." A busy callback port shows "Cannot start the local OAuth callback. Check the redirect port is available." The lock message names the file `oauth.lock`, not a path.
- MCP clients also see `AuthError` text: `request()` in `src/pinterest.mjs` prefixes it with "No usable Pinterest token." Other token errors stay generic.
- Observed: an empty `PINTEREST_ACCESS_TOKEN` is an error, not a fallback to the stored record. The reference does not say so. Intent is unconfirmed.
- Observed: `logout` calls `ensureStore`, so it creates the directory and can fail on an unsafe directory even when nothing is stored.
- Inferred: on Windows, POSIX mode bits are not enforced. Privacy depends on DPAPI and the inherited directory ACL.
- Inferred: a failure in `rmdir` in `withLock`'s `finally` can replace the callback's result.
- Unknown: DPAPI behavior on roaming or redirected profiles.

<!-- BEGIN MANUAL NOTES -->
Maintainer rationale or hand-written clarifications.
<!-- END MANUAL NOTES -->
