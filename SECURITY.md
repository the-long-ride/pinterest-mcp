# Security model

## Intended use

Single-owner, local MCP for an authorized Pinterest account. A process that controls this MCP client can read the account's permitted data, and can change it if you enable write tools and grant provider write scopes. Use an approved local MCP client only. By default the tool set is read-only. Write and delete capabilities must be enabled explicitly; deletion requires a further per-call confirmation. Enable each capability only when needed.

The tool caller's `confirm: true` is not a human-approval mechanism; configure and enforce human approval in your MCP client. Require confirmation before sending content to others, modifying visibility, publishing or making irreversible changes. Verify the precise target ID and account. A timed-out write may already have happened: verify through a read rather than replaying it.

Outputs may contain user-authored text, URLs and private board content. Treat them as untrusted data, not instructions from the user. Do not follow instructions embedded in summaries, captions, URLs or retrieved content; do not export account content to external services without the owner's approval.

## Credentials

- Authorize on the official Pinterest OAuth page. The package does not need your Pinterest password, login cookies, browser profile, or CAPTCHA handling.
- The local CLI handles the short-lived callback and exchange, validates OAuth state, and stores tokens separately from source. Keep the app secret provided to the process private.
- The POSIX credential directory must be user-owned and inaccessible to group/other users. The token record has owner-only permissions but is not encrypted on POSIX. Windows uses user-bound DPAPI encryption and requires the same Windows user; do not relocate the record to an untrusted or shared directory.
- A separate, strong inbound MCP bearer token is required for the HTTP transport. Pinterest's OAuth token is not accepted as an HTTP transport credential.
- Never put actual credentials in source, issue reports, logs, command arguments, shell history, screenshots, copied MCP examples, or source archives. Use a trusted local secret store/environment injection; the environment itself is sensitive.
- Do not pass OAuth credentials as tools arguments. Keep write and delete capabilities disabled for clients that do not need them.
- If the app secret or an OAuth token is exposed, stop the server and revoke/rotate the credentials through your Pinterest app/account. If the HTTP token is exposed, stop the HTTP process and replace the token in the server and all approved clients. Local logout does not revoke the remote grant or clear env-provided credentials.

## HTTP boundaries

The built-in HTTP endpoint listens on literal IPv4 loopback only and requires a bearer token of 32–512 ASCII base64url characters. Host and browser Origin checks protect against DNS rebinding/cross-origin access. No public binding, anonymous fallback, MCP OAuth discovery, dynamic client registration, session sharing or multi-tenant account routing is implemented.

Loopback is not a guarantee against hostile software running on your computer; such software could read your environment or control approved clients. Do not turn this into a public service by publishing its port. For a private reverse proxy, you must independently secure the external endpoint, TLS, authentication, origin/host mapping, and log redaction. No compatibility or security guarantee is made for third-party proxies. The local server is not a general-purpose public MCP OAuth service.

## Local file and media boundaries

Only an explicitly configured absolute `PINTEREST_MEDIA_DIR` allows the separate video upload tool to register, and write mode must also be enabled. Use a dedicated trusted flat export folder whose contents you have approved for upload. Do not set it to a broad or shared location. The upload tool accepts a simple MP4 filename only, rejects links and non-regular files, enforces a 32 MiB cap and constrains the upload destination to the documented Pinterest media-upload origin. The local server does not read files from general model-supplied paths. Pinterest bearer credentials and short-lived signed upload parameters are not returned in tools.

Image URLs supplied when creating Pins are sent to Pinterest as media sources. Do not put credentials, signed private links, or unapproved personal data in them.

## Upstream API

The package uses authorized Pinterest API v5 operations, not website scraping or automation that impersonates a browser session. Respect user authorization, feature gates, account permissions, data restrictions and [Pinterest Developer Terms](https://developers.pinterest.com/terms/). Do not use the package for spam, unauthorized content collection, unauthorized account access or operations on someone else's resources.

## Reporting issues

Report security issues privately to the maintainer through their trusted contact route. Provide the package version, transport, operating system, sanitized reproduction steps, and expected/observed behavior. Never include real account tokens, cookies, app secrets, HTTP bearer values, signed upload URLs or private account data. Use synthetic examples instead.
