---
schema_version: 1
id: "feature.pinterest-tools"
title: "Pinterest MCP tools"
kind: "feature"
status: "verified"
summary: "Exposes 36 fixed Pinterest API v5 operations and two ranking tools as MCP tools, gated by local write, delete and media opt-ins, with strict input schemas and sanitized results."
tags: ["pinterest", "mcp", "tools", "schema", "opt-in-gates", "error-mapping"]
source_paths: ["src/tools.mjs", "src/pinterest.mjs", "src/catalog-read.mjs", "src/catalog-write.mjs", "src/catalog-schemas.mjs", "src/compact.mjs", "src/summaries.mjs", "test/tools.test.mjs", "test/pinterest.test.mjs", "test/compact.test.mjs", "test/summaries.test.mjs", "test/helpers/tool-harness.mjs"]
related_specs: ["architecture.credentials", "interface.cli-and-transports", "workflow.video-upload", "architecture.quality-gate"]
last_doc_update_at: "2026-12-26T19:10:46Z"
last_verified_at: "2026-12-26T19:10:46Z"
last_verified_code_commit: "unavailable"
last_source_change_commit: "unavailable"
last_source_change_at: "unavailable"
source_fingerprint: "sha256:411ffd13baf31425399515a3c90f5ffb3c7a2202d543c6f46d365366c911ae62"
---

# Pinterest MCP tools

## Purpose and boundaries

- Maps the fixed catalog (`readOperations` in `src/catalog-read.mjs`, `writeOperations` in `src/catalog-write.mjs`) to MCP tools named `pinterest_<name>`. `src/pinterest.mjs` performs the calls to `https://api.pinterest.com/v5`.
- In scope: registration and gating, input schemas, request building, paging passthrough, size and timeout limits, error mapping, credential stripping.
- Out of scope: OAuth and token storage ([credentials](../architecture/credentials.md)); transports and CLI ([CLI and transports](../interfaces/cli-and-transports.md)); the upload sequence ([video upload](../workflows/video-upload.md)); CI ([quality gate](../architecture/quality-gate.md)).
- Route, verb and host are fixed by the catalog. Callers cannot supply a URL, route, verb or auth header (comment in `src/catalog-write.mjs`).

## Observable behavior

### Tool inventory and gates

Gate logic: `allowed()` in `src/tools.mjs`. GET is always enabled. Other verbs need `PINTEREST_ENABLE_WRITES=1`. DELETE also needs `PINTEREST_ENABLE_DELETES=1` and `confirm: true` per call. Upload also needs an absolute `PINTEREST_MEDIA_DIR`. `registerTools()` registers only enabled tools; the handler re-checks `allowed()` on each call ("This operation is disabled by the local server settings.").

| Tool (`pinterest_` prefix) | Method | Route (under `/v5`) | Gate |
|---|---|---|---|
| get_profile | GET | /user_account | read |
| account_analytics | GET | /user_account/analytics | read |
| top_pins | GET | /user_account/analytics/top_pins | read |
| top_video_pins | GET | /user_account/analytics/top_video_pins | read |
| list_followers | GET | /user_account/followers | read |
| list_following | GET | /user_account/following | read |
| list_followed_boards | GET | /user_account/following/boards | read |
| list_linked_businesses | GET | /user_account/businesses | read |
| list_websites | GET | /user_account/websites | read |
| list_boards | GET | /boards | read |
| get_board | GET | /boards/{board_id} | read |
| list_board_pins | GET | /boards/{board_id}/pins | read |
| list_sections | GET | /boards/{board_id}/sections | read |
| list_section_pins | GET | /boards/{board_id}/sections/{section_id}/pins | read |
| list_pins | GET | /pins | read |
| get_pin | GET | /pins/{pin_id} | read |
| pin_analytics | GET | /pins/{pin_id}/analytics | read |
| multi_pin_analytics | GET | /pins/analytics | read |
| list_media | GET | /media | read |
| get_media | GET | /media/{media_id} | read |
| search_boards | GET | /search/boards | read |
| search_pins | GET | /search/pins | read |
| search_partner_pins | GET | /search/partner/pins | read |
| trending_keywords | GET | /trends/keywords/{region}/top/{trend_type} | read |
| rank_pins | GET | /pins or /boards/{board_id}/pins, several pages | read |
| rank_boards | GET | /pins, several pages, then /boards | read |
| create_board | POST | /boards | writes |
| update_board | PATCH | /boards/{board_id} | writes |
| create_section | POST | /boards/{board_id}/sections | writes |
| update_section | PATCH | /boards/{board_id}/sections/{section_id} | writes |
| create_pin | POST | /pins | writes |
| update_pin | PATCH | /pins/{pin_id} | writes |
| save_pin | POST | /pins/{pin_id}/save | writes |
| follow_user | POST | /user_account/following/{username} | writes |
| upload_video | POST | /media (then signed upload origin) | writes + absolute media dir |
| delete_board | DELETE | /boards/{board_id} | writes + deletes + `confirm` |
| delete_section | DELETE | /boards/{board_id}/sections/{section_id} | writes + deletes + `confirm` |
| delete_pin | DELETE | /pins/{pin_id} | writes + deletes + `confirm` |

Counts (`toolCounts`, test `registered operations depend on explicit opt-ins`): no flags 26; writes 34; writes and deletes 37; plus absolute media dir 38 (26 read, 8 ordinary writes, 1 upload, 3 deletes). Annotations: `readOnlyHint` for GET; `destructiveHint` for DELETE and PATCH; `openWorldHint` true.

### Input validation

- Schema is `z.strictObject` of path, query, body and extra fields (`confirm` on deletes, `z.literal(true)`). Unknown keys fail: "Arguments do not match the tool schema."
- `start_date` later than `end_date` fails (`registerTools`). No maximum range is enforced locally.
- PATCH with no body fields fails: "Supply at least one field to update."
- IDs (`id` in `src/catalog-schemas.mjs`): digit strings, 1–40 digits, never JavaScript numbers. Dates: `YYYY-MM-DD`, UTC, and must be real dates.
- Explicit `null` clears: `update_pin` for `title`, `description`, `alt_text`, `link`, `board_section_id`; `update_board` for `description`. Omitted fields are not sent.

### Limits (copied from code)

- Paging: `page_size` 1–250; `bookmark` 1–8192 characters, opaque.
- Analytics: `num_of_pins` 1–50; `created_in_last_n_days` literal 30; metric arrays 1–100; `pin_ids` 1–100.
- Text: `query`, `term`, `locale`, `domain`, `domains` strings 1–2048; `include_keywords` 1–50 items of 1–100 characters.
- Arrays: `creative_types` and `domains` 1–100; trend `interests`, `genders`, `ages` 1–100; `limit` 1–50.
- `country_code` (partner search): AU, CA, GB, IE, NZ, US.
- Boards: `name` 1–180 after trim; `description` max 2000.
- Pins: `title` 100; `description` 800; `alt_text` 500; `dominant_color` `#rrggbb`; `ai_disclosures.values` max 2; carousel 2–5 items (`multiple_*` sources), 1–5 slots (`update_pin`).
- URLs: HTTPS, max 2048, no embedded credentials.
- Inline images: padded base64 `data` max 900,000 characters, no data URI; `content_type` image/jpeg or image/png.
- `follow_user` username: 1–40 characters `[A-Za-z0-9_]`, not all digits.
- Upload `filename` 1–120 characters (file limits in the workflow).
- Request body max 2 MiB; response max 2 MiB (`jsonResponse`).
- Timeouts: API 25,000 ms; upload POST 120,000 ms.
- `Retry-after` shown on 429 only when 1–8 digits.

### Request building

- `request()` accepts GET, POST, PATCH, DELETE. Route must match `^/(?:[A-Za-z0-9_%+-]+/)*[A-Za-z0-9_%+-]+$`, with `%` only as `%2B` and no `//`. Path params are `encodeURIComponent`-ed after schema checks (`GB+IE` → `GB%2BIE`).
- Headers: `Authorization: Bearer <token>`, `Accept: application/json`; `Content-Type: application/json` only with a body. The body is omitted for GET and DELETE and when empty, except `follow_user`, which sends `{}`.
- `redirect: 'error'`. The token comes from `getAccessToken()` per request and must be a non-empty string without whitespace or control characters.
- Arrays: repeated keys where `repeatKeys` lists them: `list_board_pins` → `creative_types`; `list_pins` → `creative_types`, `domains`; `multi_pin_analytics` → `pin_ids`; `trending_keywords` → `interests`, `genders`, `ages`, `include_keywords`. All other arrays are one parameter, comma-joined (e.g. `metric_types`: `SAVE,IMPRESSION`). Numbers and booleans are stringified; `undefined` is skipped.

### Paging

Passthrough: each call returns one page with its `bookmark` (a null one is dropped when trimming); only the ranking tools loop. `page_size` and `bookmark` apply to list_followers, list_following, list_followed_boards, list_websites, list_boards, list_board_pins, list_sections, list_section_pins, list_pins, list_media and search_boards. `search_pins` and `search_partner_pins` take `bookmark` only (partner also `limit`). `trending_keywords` takes `limit`.

### Responses and credential stripping

- Success: JSON as MCP text. HTTP 204 returns `{"success":true}`.
- `withoutUploadCredentials()` (`src/pinterest.mjs`) removes `upload_parameters` and `upload_url` recursively from every successful result.
- Failure: `isError: true` with text. Upstream bodies are never echoed.

### Trimmed responses

`compactorFor()` in `src/compact.mjs` picks a trimming function per operation. GET tools that have one accept `full: true`, which skips it and is not sent to Pinterest. Writes that return a Pin or board are always trimmed.

- Pins: `media` becomes `media_type`, one `image_url`, `duration` and carousel `items`; `board_owner` stays only on other people's Pins; product, standard, promoted and removable flags, `dominant_color` and empty fields are dropped.
- Boards: images, `collaborator_count`, `is_ads_only` and `board_pins_modified_at` are dropped.
- Analytics: `daily_metrics` is dropped only where `summary_metrics` has values.
- Trends: `time_series` and `predicted_time_series` are dropped. Linked businesses: `image_*` is dropped.
- Unknown fields are kept.

### Ranking tools

`src/summaries.mjs` reads pages of up to 100 Pins with `pin_metrics=true` and sorts by `metric` from `90d` (default) or `lifetime_metrics`.

- `limit` 1–50 (default 10); `max_pins` 1–2500 (default 1000); no new page starts after `TIME_BUDGET_MS` = 30,000 ms.
- An error on the first page fails the call. Later errors, the time limit, `max_pins` or a repeated bookmark give `complete: false` with `stopped`.
- Pins without the metric are counted in `pins_scanned` but not ranked; if none has it, `note` lists the metrics that exist.
- `rank_boards` adds board names when it can; a failure there does not fail the ranking.

### Error mapping

`statusError()`: text is `Pinterest HTTP <status>. <message>`.

- 400: Check the selected fields, dates and media.
- 401: Reauthorize with the local login command or replace your access token.
- 403: Check app approval, OAuth scopes, account role and ownership.
- 404: Resource does not exist or is not accessible.
- 409: Refresh the resource before retrying.
- 429: Rate limited. Wait before retrying (plus "Retry after N seconds." when valid).
- Other: Pinterest rejected or could not complete the request.

Other fixed messages: connection failed or timed out; missing, empty, non-JSON or unreadable response; response over 2 MiB ("Request a smaller page or narrower filters."); request body over 2 MiB; invalid API route; "No usable Pinterest token." Any other thrown error becomes "Pinterest operation failed." (Inferred defensive path.)

**Write-may-have-succeeded rule.** For non-GET calls (DELETE included), append " The write may have succeeded. Inspect Pinterest before retrying." when the fetch throws, the status is 500 or higher, or the response body is missing, empty, over 2 MiB, non-JSON or unreadable. 4xx (including 429) and GET calls get no suffix.

## Workflow

1. Startup: `registerTools()` filters by `allowed()` and registers only enabled tools.
2. Call: the SDK validates the strict schema; the handler re-checks `allowed()`, `safeParse`s, then applies the date-order and PATCH checks.
3. Body is built from picked fields; path params are substituted and encoded.
4. Upload goes to `uploadVideo()`. Others go to `request()`, which validates, fetches with a 25 s timeout, maps status errors, and reads at most 2 MiB.
5. Success is stripped of upload credentials, trimmed unless `full`, and returned as text; failure returns `PinterestError` text or the generic message.

## Code map

- `src/tools.mjs` — `allowed()`, `listToolNames()`, `toolCounts()`, `registerTools()`.
- `src/catalog-read.mjs` — `read()` and the 24 GET entries with `repeatKeys`.
- `src/catalog-write.mjs` — `write()`, `confirm`, `httpsUrl`, the `source` union, the 8 writes, 3 deletes, `upload_video`.
- `src/catalog-schemas.mjs` — `id`, `bookmark`, `page`, `dateRange`, `audienceFilters`, `topPinLimits`, metric, creative, region and interest enums.
- `src/compact.mjs` — `compactorFor()`, `compactPin()`.
- `src/summaries.mjs` — `summaryOperations`, `rankPins()`, `rankBoards()`, `scan()`.
- `src/pinterest.mjs` — `makePinterestClient()`, `request()`, `uploadVideo()`, `statusError()`, `jsonResponse()`, `PinterestError`, `withoutUploadCredentials()`.
- `test/tools.test.mjs` — gate counts; 35-case fixture (route, verb, host, bearer, `redirect`); array and bookmark encoding; rejected and disabled calls send no request; null clearing.
- `test/pinterest.test.mjs` — error text with no token or body echo; write suffix; no replay; bad responses; 204; token and route checks before I/O; upload paths.
- `test/compact.test.mjs`, `test/summaries.test.mjs` — trimming, `full`, paging, ordering, partial results.
- `test/helpers/tool-harness.mjs` — `setup()`: registers tools with a fake fetch and token.

## Interfaces and data

- MCP tools: 38 possible names, gated as above.
- Outbound: Pinterest API v5 only, plus one signed multipart POST in `uploadVideo()`.
- Local state: none in these files. The token is injected.
- Side effects: writes, deletes and follows occur only with their gates set; deletes need `confirm: true`. Pin creation may publish content (tool description).

## Verification

- Tests pass on Windows. No call has been made to the real Pinterest API.
- Covered by tests: gate counts; 35 non-upload routes and verbs; array and bookmark encoding; invalid input sends no request; error text without secrets; write suffix; 204; oversized and non-JSON responses; token and route checks; upload paths (in `workflow.video-upload`).
- Not seen in tests: `multiple_image_*` sources, `ai_disclosures`, `dominant_color`, `update_pin` carousel slots, `search_partner_pins` and `trending_keywords` array parameters.

## Related documentation

- [Credentials](../architecture/credentials.md)
- [CLI and transports](../interfaces/cli-and-transports.md)
- [Video upload](../workflows/video-upload.md)
- [Quality gate](../architecture/quality-gate.md)
- Not linked: `docs/reference.md` (tool catalog, gates), `SECURITY.md` (trust model), `docs/architecture-rules.md` (ARCH-001 import rules).

## Known limitations and open questions

- Response shapes come from the API description, not a real account. It shows `impression`, `pin_click`, `clickthrough`, `reaction` and `comment` in `pin_metrics`; the `save` key is Inferred.

- Count mismatch: `docs/reference.md` groups upload apart from writes, but `toolCounts().write` counts `upload_video`, giving 9 when upload is enabled.
- `pinterest.mjs` places `AuthError` messages in tool output. Safe only if `auth-common.mjs` messages stay free of secrets (architecture-rules review item).
- `list_pins` accepts `domain` and `domains` together. Unknown whether Pinterest rejects that.
- No local date-range cap. Unknown whether Pinterest enforces one.
- `AbortSignal.timeout` likely bounds body reads too (Inferred; untested).
- Windows: `O_NOFOLLOW` absent; `nlink` behavior Unknown.

<!-- BEGIN MANUAL NOTES -->
None yet.
<!-- END MANUAL NOTES -->
