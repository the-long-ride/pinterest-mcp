---
schema_version: 1
id: "workflow.video-upload"
title: "Video upload to Pin"
kind: "workflow"
status: "verified"
summary: "Runs from pinterest_upload_video through pinterest_get_media to pinterest_create_pin with a video_id source: local MP4 validation, media registration, signed upload, status check, then Pin creation."
tags: ["pinterest", "video", "upload", "media", "pins", "failure-branches"]
source_paths: ["src/tools.mjs", "src/pinterest.mjs", "src/catalog-write.mjs", "src/catalog-read.mjs", "src/catalog-schemas.mjs", "test/pinterest.test.mjs"]
related_specs: ["feature.pinterest-tools", "architecture.credentials"]
last_doc_update_at: "2026-12-26T19:10:46Z"
last_verified_at: "2026-12-26T19:10:46Z"
last_verified_code_commit: "unavailable"
last_source_change_commit: "unavailable"
last_source_change_at: "unavailable"
source_fingerprint: "sha256:524004a97a9b322c2be605c7725edf44f6fbbb0ec4e5825bc9f5b339affaf4fe"
---

# Video upload to Pin

## Purpose and boundaries

- Covers the path from a local MP4 to a video Pin: `pinterest_upload_video` (`upload_video` in `src/catalog-write.mjs`), `pinterest_get_media` (`get_media` in `src/catalog-read.mjs`), and `pinterest_create_pin` with `media_source.source_type` `video_id`.
- Upload alone does not publish a Pin. The upload function is `uploadVideo()` in `src/pinterest.mjs`.
- Out of scope: the general tool gates and error mapping (see [pinterest tools](../features/pinterest-tools.md)); token acquisition (see [credentials](../architecture/credentials.md)).
- The server does not poll. It does not check media status before `create_pin`. Status checks are the caller's job.

## Observable behavior

- Availability: `upload_video` is registered only when `PINTEREST_ENABLE_WRITES=1` and `PINTEREST_MEDIA_DIR` is an absolute path (`allowed()` in `src/tools.mjs`). Otherwise the tool is absent from `tools/list`. Its handler also re-checks at call time.
- `get_media` and `create_pin` have no upload-specific gate. `create_pin` needs writes only.
- Only one simple `.mp4` filename is accepted, and only from `PINTEREST_MEDIA_DIR`. Paths are rejected.
- Results never include `upload_parameters` or `upload_url` (`withoutUploadCredentials`), and no account bearer token is sent to the signed upload host.
- Limits: file 12 bytes to 32 MiB (33,554,432 bytes, `MAX_VIDEO`); `filename` 1–120 characters; `cover_image_key_frame_time` an integer ≥ 0; `cover_image_url` HTTPS, max 2048, no credentials; `media_id` digits 1–40.

## Workflow

1. **Call `pinterest_upload_video`** with `{"filename":"<name>.mp4"}`. Extra keys fail the strict schema: "Arguments do not match the tool schema."
2. **Env check** in `uploadVideo()`. Fails if writes are not `1` or the media dir is missing or relative: "Set PINTEREST_ENABLE_WRITES=1 and PINTEREST_MEDIA_DIR to an absolute dedicated export folder." Stop; no I/O.
3. **Filename check**: `^[A-Za-z0-9][A-Za-z0-9 _.-]{0,115}\.mp4$` (case-insensitive) and no `..`. Fails: "Supply one simple .mp4 filename, not a path." Stop; no I/O.
4. **Local file check** (no network):
   - `realpath(dir)`, join filename, `lstat`. Must be a regular file, not a symlink, `nlink` 1.
   - `open` with `O_RDONLY`, `O_NOFOLLOW` and `O_NONBLOCK` where available. `fstat` must match the same dev and inode, be regular, have `nlink` 1, and be 12 bytes to 32 MiB.
   - Read the whole file. Bytes 4–8 must be `ftyp`.
   - Any failure: "Not a readable regular MP4 (12 bytes to 32 MiB) in the configured export folder." Stop; no request sent.
5. **Register media**: `POST https://api.pinterest.com/v5/media` with body `{"media_type":"video"}` and the account bearer, through the standard `request()` path.
   - Failure: standard status message. Connection failure, 5xx or unreadable body adds "The write may have succeeded. Inspect Pinterest before retrying." 4xx adds nothing.
   - A registration may exist at Pinterest even if this step is reported as failed (Inferred from the write-suffix rule).
6. **Validate registration** (`uploadVideo()`):
   - `upload_url` must parse and have origin `https://pinterest-media-upload.s3-accelerate.amazonaws.com`, path `/`, no credentials, query or fragment.
   - `media_id` must be digits only; `upload_parameters` must be an object.
   - Failure: "Unrecognized upload target or registration; no file was sent." Stop; no upload.
7. **Build the signed form**:
   - Every key of `upload_parameters` must be one of `Content-Type`, `key`, `policy`, `x-amz-algorithm`, `x-amz-credential`, `x-amz-date`, `x-amz-security-token`, `x-amz-signature`, and each value a string of at most 12,288 characters. Failure: "Unrecognized upload field; no file was sent."
   - `key`, `policy` and `x-amz-signature` must be present. Failure: "Incomplete signed upload; no file was sent."
   - Append the file as a Blob (`video/mp4`) named by the filename.
8. **Upload**: `POST` the form to `upload_url` with no `Authorization` header, `redirect: 'error'`, and a 120,000 ms timeout. The response body is cancelled.
   - Thrown error or non-2xx: "Upload was not confirmed. Check media_id <id> before retrying." The message does not carry the "may have succeeded" wording. The caller must inspect the media ID.
9. **Success**: returns `{"media_id":"<id>","uploaded":true,"next":"Use pinterest_get_media to check for processing success before creating a video Pin."}` as text.
10. **Call `pinterest_get_media`** with `{"media_id":"<id>"}`. This is a GET to `/v5/media/{media_id}`.
    - Not ready: the caller repeats the call later. The server does not wait. Status field names and values are not defined in code (Unknown; the test mock uses `ready`, the tool description says `succeeded`).
    - Ready: continue to step 11.
    - Errors: standard mapping; 404 "Resource does not exist or is not accessible."; 401 and 403 as defined in the tools spec.
    - Upload credential keys are stripped from the result.
11. **Call `pinterest_create_pin`** with `board_id` and `media_source`:
    `{"source_type":"video_id","media_id":"<id>","cover_image_url":"<https url, optional>","cover_image_key_frame_time":<int ≥ 0, optional>}`.
    - Other `create_pin` fields are optional: `title`, `description`, `link`, `alt_text`, `board_section_id`, `ai_disclosures`, `dominant_color`. Extra keys in `media_source` fail the strict union.
    - Code does not check media status. Creating before `succeeded` is accepted by the server and fails upstream only if Pinterest rejects it (Unknown).
    - `POST /v5/pins`. The description says Pin creation may publish content.
    - `cover_image_url` is forwarded to Pinterest, not fetched locally (`docs/reference.md`).
    - Failure: standard mapping. 5xx, timeout or unreadable body adds the write-may-have-succeeded suffix; check the Pins on the board before retrying.

### Failure branches at a glance

| Stage | Outcome | Request sent |
|---|---|---|
| Writes off, or media dir unset or relative | Tool absent, or disabled/setup message | No |
| Bad filename | "Supply one simple .mp4 filename..." | No |
| Local file not a readable MP4 in range | "Not a readable regular MP4..." | No |
| Registration fails | Status or connection message; suffix on 5xx or connection | Yes (registration) |
| Registration invalid | "Unrecognized upload target or registration..." | Yes (registration) |
| Form invalid | "Unrecognized upload field" / "Incomplete signed upload" | Yes (registration) |
| Signed upload fails | "Upload was not confirmed. Check media_id..." | Yes (both) |
| Media not ready | Caller repeats `get_media` | Yes (per call) |
| `create_pin` fails | Standard mapping; suffix on 5xx or connection | Yes |

## Code map

- `src/tools.mjs` — `allowed()` (upload gate); `registerTools()` (strict schema, `withoutUploadCredentials`, dispatch to `uploadVideo()`).
- `src/catalog-write.mjs` — `upload_video` entry (`upload: true`, `extraShape.filename`); `source` union with `video_id` branch; `httpsUrl`.
- `src/catalog-read.mjs` — `get_media` entry.
- `src/catalog-schemas.mjs` — `id` (digits 1–40).
- `src/pinterest.mjs` — `uploadVideo()` (env check, filename check, local validation, registration, target and field checks, signed POST); `request()` (registration call, write-suffix rule); `withoutUploadCredentials()`; `MAX_VIDEO`, `SIGNED_UPLOAD_ORIGIN`, `UPLOAD_FIELDS`.
- `test/pinterest.test.mjs` — `isolated MP4 import: ...` (validation, origin, no auth header, no returned signed fields, symlink case on non-Windows); `upload stops on missing settings, a bad registration or an unconfirmed transfer`.

## Interfaces and data

- Tools: `pinterest_upload_video`, `pinterest_get_media`, `pinterest_create_pin`.
- Outbound: `POST /v5/media`; signed `POST` to the S3-accelerate upload origin (multipart, `video/mp4` file part); `GET /v5/media/{media_id}`; `POST /v5/pins`.
- Local: read-only access to one MP4 in the configured folder. No temp files and no writes locally (per the code shown).
- Results: `media_id`, `uploaded`, `next` on upload; upstream media records with credential keys removed.

## Verification

- Tests pass on Windows, using a fake Pinterest. A real upload has not been tried.
- `test/pinterest.test.mjs` covers the upload happy path (two requests, no auth header on the second, file name and size, no signed fields in result), bad filenames, invalid and non-MP4 files, symlinks (non-Windows), a non-Pinterest target, missing env, a bad registration, unknown upload fields, incomplete signed fields, and a non-2xx transfer.
- Not covered in these files: `get_media` status transitions, `create_pin` with `video_id` (with or without `cover_image_*` fields), and the 32 MiB cap.

## Related documentation

- [Pinterest MCP tools](../features/pinterest-tools.md)
- [Credentials](../architecture/credentials.md)
- Other docs, not linked: `docs/reference.md` section "Creating Pins with media" (upload steps), `SECURITY.md` "Local file and media boundaries".

## Known limitations and open questions

- The server never waits for media processing. The "wait for succeeded" rule lives only in text (tool description and `docs/reference.md`).
- `create_pin` does not require a succeeded media ID; a not-ready ID is sent as-is.
- A failed step after registration leaves a registered media record that the server cannot delete (there is no media delete tool). Inferred from the tool catalog.
- The upload failure message does not use the write-may-have-succeeded suffix. It names the media ID instead.
- Symlink checks rely on `lstat` and `nlink`; on Windows `O_NOFOLLOW` is absent and `nlink` behavior is Unknown.
- The 12-byte minimum and `ftyp` check are not in `docs/reference.md`.
- Upload payload size: body is not checked against the 2 MiB request limit (that check is in the JSON path only). The file is capped at 32 MiB and sent as multipart. Whether Pinterest accepts that size is Unknown.

<!-- BEGIN MANUAL NOTES -->
None yet.
<!-- END MANUAL NOTES -->
