# Reference

Full setup, settings, tools and troubleshooting. For the short version, see the [README](../README.md).

A personal, unofficial Model Context Protocol server for the [Pinterest API v5](https://developers.pinterest.com/docs/api/v5/introduction/). One Node.js package supports both local stdio and authenticated, loopback-only Streamable HTTP. It is intended for one owner using their own authorized Pinterest account, not a shared hosted service.

The server uses Pinterest's authorized API instead of scraping pages, cookies, passwords, or private endpoints. What an account can do depends on the API features, access tier, granted OAuth scopes and permissions on the target board or Pin.

## Manual setup

Requires **Node.js 22.12.0 or later** and npm.

Install from source:

```sh
git clone https://github.com/the-long-ride/pinterest-mcp.git
cd pinterest-mcp
npm ci --omit=dev
npm install -g .
```

The last command makes `pinterest-mcp` available everywhere. To skip it, run `node bin/pinterest-mcp.mjs` from this folder instead.

### 1. Prepare your Pinterest app

1. Visit [Pinterest Developer apps](https://developers.pinterest.com/apps/). You need a verified business account to administer a developer app.
2. Follow Pinterest's [Connect app guide](https://developers.pinterest.com/docs/getting-started/connect-app/) and request Trial access. Pinterest reviews the request; an ordinary account login alone is not an API credential. Choose an app name without the word "Pinterest", as required by the registration form.
3. When approved, copy your app's ID and client secret for your own use. In its Manage → Configure → Redirect URIs section, add this exact redirect URI:

   ```text
   http://127.0.0.1:37891/callback
   ```

4. Keep the app secret and all OAuth tokens private.

For real publishing, note that Pinterest's [Trial access](https://developers.pinterest.com/docs/key-concepts/access-tiers/) restricts the visibility of created Pins and boards to their creator. Apply for Standard access if needed. This server does not change your app tier, grant permissions, or make private resources public.

### 2. Authorize your account

Set these variables in a private terminal or your local client's secret/environment configuration:

- `PINTEREST_CLIENT_ID`: app ID.
- `PINTEREST_CLIENT_SECRET`: app secret.
- `PINTEREST_SCOPES`: optional list of approved permissions. Read-only scopes are used by default.
- `PINTEREST_REDIRECT_URI`: optional override; it must exactly match another registered literal loopback redirect.

On Windows PowerShell, this example prompts for the secret without putting it in your command history:

```powershell
$env:PINTEREST_CLIENT_ID = Read-Host "App ID"
$env:PINTEREST_CLIENT_SECRET = ([pscredential]::new('app',(Read-Host "App secret" -AsSecureString))).GetNetworkCredential().Password

pinterest-mcp login
```

On macOS/Linux (Bash):

```bash
read -r -p "App ID: " PINTEREST_CLIENT_ID
read -r -s -p "App secret: " PINTEREST_CLIENT_SECRET
echo
export PINTEREST_CLIENT_ID PINTEREST_CLIENT_SECRET

pinterest-mcp login
```

Open the authorization link printed in your terminal, sign in on Pinterest's official website, and review the requested permissions. The callback waits for up to three minutes. Check the terminal to confirm that login finished; the callback page alone does not prove the token exchange completed.

The CLI keeps the OAuth token record in your private local config directory, not the code repository. On subsequent launches, continue supplying the same client ID and secret to allow on-demand token refresh. The app secret is not saved in the record. The current Pinterest OAuth system uses refresh tokens whose rolling expiry is extended when refreshed in time; if the grant expires or is revoked, repeat login.

**Alternative:** if your approved app already has a current API access token, set `PINTEREST_ACCESS_TOKEN` privately in your server environment. This overrides the saved OAuth record and is not automatically refreshed. A dashboard-generated production-limited test token is read-only and lasts 24 hours. This server targets the standard API host, not the sandbox-token host.

### 3. Connect your MCP client (stdio)

Recommended for a local coding assistant. The client launches the process, sends MCP requests over stdin and reads JSON-RPC from stdout.

```json
{
  "mcpServers": {
    "pinterest": {
      "command": "pinterest-mcp",
      "args": ["stdio"]
    }
  }
}
```

Use your MCP client's supported mechanism for secret environment injection, including the variables from step 2. For graphical clients, ensure the client process really receives the required environment. Tool arguments must never carry credentials.

Some Windows clients cannot execute npm-generated command shims directly. Use `npm root -g` to locate the installed package directory and configure Node with the absolute entry point instead (replace the example path):

```json
{
  "mcpServers": {
    "pinterest": {
      "command": "node",
      "args": [
        "C:/Users/YOUR_USER/AppData/Roaming/npm/node_modules/@the-long-ride/pinterest-mcp/bin/pinterest-mcp.mjs",
        "stdio"
      ]
    }
  }
}
```

Run the client as the OS user that performed login. `pinterest-mcp` with no transport argument also selects stdio. Do not use a shell to wrap a piped stdio server unless your client requires it.

### 4. Or use Streamable HTTP

Set a **separate** strong token for the MCP endpoint. It is not your Pinterest API token. Give the same local token only to your trusted MCP client.

PowerShell:

```powershell
$env:MCP_HTTP_TOKEN = node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
pinterest-mcp http
```

Bash:

```bash
export MCP_HTTP_TOKEN="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
pinterest-mcp http
```

Keep the server running. The endpoint is `http://127.0.0.1:3333/mcp`. Use your preferred client's Streamable HTTP configuration, for example:

```json
{
  "mcpServers": {
    "pinterest": {
      "url": "http://127.0.0.1:3333/mcp",
      "headers": {
        "Authorization": "Bearer YOUR_LOCAL_MCP_HTTP_TOKEN"
      }
    }
  }
}
```

This example uses a placeholder: substitute the independent token using a private local settings/secret store. Your client may require a transport field such as `type: "http"` or `transport: "streamable-http"`; consult that client's schema.

Use `--port 3333` or `MCP_HTTP_PORT` to choose the port. The HTTP server requires the bearer token for requests, accepts only the exact loopback Host, and rejects invalid browser origins. It uses stateless Streamable HTTP with JSON responses and without stream resumption or standalone event subscriptions. It is **not** the legacy HTTP+SSE transport.

HTTP is an alternative local transport, not an internet-ready multi-user OAuth service. There is no MCP OAuth discovery or user registration flow. No public interface or unauthenticated mode is provided. A trusted, explicitly configured reverse proxy or secure tunnel for your own remote clients can terminate HTTPS, direct requests only to the local port, preserve or rewrite Host to exactly 127.0.0.1:<port>, and retain the independent bearer check. Do not weaken Origin checks or use the Pinterest OAuth token for this inbound authorization. Firewall the backend and require independent strong access control at the proxy. This is not a supported browser cross-origin, multi-user OAuth, or public-cloud deployment configuration, and it does not enable automatic sign-in in hosted ChatGPT clients. Never publish it solely behind a guessed URL or rely on Pinterest's OAuth token as inbound HTTP authorization.

## What you can do

Call `tools/list` through either transport for the actual tool names, schemas and availability. Examples of authorized operations include reading account information, listing and searching your boards and Pins, listing board sections, inspecting analytics, creating/updating boards or Pins, saving existing Pins to boards, and deleting resources with explicit opt-in. The package focuses on personal-account/organic workflows; it does not expose direct messages, unfollow, credential/profile-password editing, account-permission changes, advertising/billing/financial transactions, or unrestricted private API operations. Pinterest's partner search is restricted and only supports selected countries. Pin updates and multi-Pin analytics are also restricted/beta features; a listed tool and granted write scope do not imply that Pinterest has enabled the API operation for your app.

A safe first call is `pinterest_get_profile`, followed by `pinterest_list_boards`. Page-oriented API tools return a bookmark when more data exists; pass it to the next call. Do not treat a single page as the entire account.

Example calls (tool arguments, not shell commands):

| Tool | Example arguments | Purpose |
|---|---|---|
| `pinterest_get_profile` | `{}` | Identify the authenticated account |
| `pinterest_list_boards` | `{}` | Inspect boards |
| `pinterest_list_board_pins` | `{"board_id":"YOUR_BOARD_ID"}` | Inspect a board's Pins |
| `pinterest_create_board` | `{"name":"Design References"}` | Create once writing is explicitly enabled |
| `pinterest_create_pin` | `{"board_id":"YOUR_BOARD_ID","title":"Reference","media_source":{"source_type":"image_url","url":"https://example.com/your-image.jpg"}}` | Publish an image you are authorized to use |
| `pinterest_save_pin` | `{"pin_id":"YOUR_PIN_ID","board_id":"YOUR_BOARD_ID"}` | Save an existing Pin to a chosen board |
| `pinterest_delete_pin` | `{"pin_id":"YOUR_PIN_ID","confirm":true}` | Delete only after enabling delete mode and reviewing the actual ID |

IDs are numeric strings (not JavaScript numbers): replace the descriptive placeholders with actual IDs returned by Pinterest. Do not copy or republish other people's art without appropriate permission. Search access is not the same as unrestricted public-Pinterest search; provider rules may limit which Pins and boards the app can find.

### Tool catalog

All tool names begin with `pinterest_`. The 38 possible tools comprise 26 reads, eight ordinary writes, one optional video upload, and three deletes. `tools/list` excludes locally disabled tools; available tools can still be refused by Pinterest.

| Group | Read | Write (opt-in) | Delete (separate opt-in) |
|---|---|---|---|
| Account and audience | `get_profile`, `list_followers`, `list_following`, `list_followed_boards`, `list_linked_businesses`, `list_websites` | `follow_user` | |
| Boards | `list_boards`, `get_board`, `list_board_pins` | `create_board`, `update_board` | `delete_board` |
| Sections | `list_sections`, `list_section_pins` | `create_section`, `update_section` | `delete_section` |
| Pins | `list_pins`, `get_pin` | `create_pin`, `update_pin`, `save_pin` | `delete_pin` |
| Analytics | `account_analytics`, `top_pins`, `top_video_pins`, `pin_analytics`, `multi_pin_analytics`, `rank_pins`, `rank_boards` | | |
| Discovery | `search_boards`, `search_pins`, `search_partner_pins`, `trending_keywords` | | |
| Media | `list_media`, `get_media` | `upload_video` (requires dedicated export folder) | |

### Short responses

To save context, Pin, board, analytics, trend and linked-business responses are trimmed by default. Each image keeps one URL, and rarely needed flags and empty fields are dropped. Analytics keep the totals but not the daily rows, and trends drop the weekly history. Read tools that trim accept `"full": true` to return everything Pinterest sent.

### Ranking Pins and boards

`pinterest_rank_pins` and `pinterest_rank_boards` read the pages for you and return only the ranking, for example `{"metric":"save","limit":5}`. They use the metrics Pinterest reports on your own Pins, over the last 90 days or `"period":"lifetime"`. By default they scan 1,000 Pins (at most 2,500) and start no new page after 30 seconds. If `complete` is `false`, the ranking covers only the Pins scanned so far, and `stopped` says why. Use `board_id` with `rank_pins` to narrow it down.

### Editing a Pin

`pinterest_update_pin` represents Pinterest's restricted/beta update operation. The authenticated account must own the Pin and the app must have access to the feature. Check the current tool schema for supported editable fields, including whether a field can be cleared with JSON `null`; omitting a field does not request that it be cleared. A board move may require access to both source and destination. There is no browser-session workaround for missing privileges.

### Creating Pins with media

For `pinterest_create_pin`, choose one of the supported `media_source` types: HTTPS image URL, padded JPEG/PNG base64, carousel of two to five URLs/images, or a successfully processed video media ID. Use image URLs for large assets; inline base64 is limited to 900,000 characters per image and transport/request body limits may be lower for multiple images. Your HTTPS image URLs are forwarded to Pinterest, not downloaded by this local MCP server. Do not send URLs with embedded credentials or private links.

Video uploading is deliberately off by default even when ordinary writing is enabled. To allow it, supply an absolute `PINTEREST_MEDIA_DIR` containing only the MP4 files you intend to upload. The server only accepts a simple filename from that directory, a regular single-linked file no larger than 32 MiB, and sends it to Pinterest's designated signed upload host. Do not grant access to your home directory or an entire project tree.

1. Invoke `pinterest_upload_video` with `{"filename":"clip.mp4"}`.
2. Check its returned `media_id` with `pinterest_get_media`; wait until Pinterest reports success.
3. Invoke `pinterest_create_pin` with an authorized board ID and `media_source` such as `{"source_type":"video_id","media_id":"YOUR_MEDIA_ID","cover_image_url":"https://example.com/cover.jpg"}`.

Uploading alone does not publish a Pin. Upload capability credentials are not returned as MCP results. If upload status is uncertain, inspect the media ID before trying again. The API may restrict video uploads for some apps.

## Read, write and deletion safeguards

The default configuration is read-only. OAuth scopes are independent of the local tool gates:

| Setting | Meaning |
|---|---|
| `PINTEREST_SCOPES` omitted | Request `user_accounts:read,boards:read,pins:read` for login |
| `PINTEREST_ENABLE_WRITES=1` | Opt in to write tools; the token also needs the relevant write scopes |
| `PINTEREST_ENABLE_DELETES=1` | In addition to writes, opt in to deletion tools; every delete also requires the explicit per-call confirmation |

If managing ordinary boards and Pins, a suitable OAuth scope list is `user_accounts:read,boards:read,boards:write,pins:read,pins:write`. Set that before `login` if you want to grant those permissions, then restart the server with writes enabled. Additional scope examples are `boards:read_secret,pins:read_secret` for reading and `boards:write_secret,pins:write_secret` for managing secret content when authorized. Account-owned search requires the relevant secret-read scopes (`search_boards`: `boards:read_secret`; `search_pins`: also `pins:read_secret`, in addition to ordinary read scopes). Following a user requires `user_accounts:write`. Analytics and partner features can require further access. These scopes concern separate provider permissions; passing them to login does not bypass app review or access control. Request only what your workflow needs.

For example, after deliberately changing the OAuth scope grant:

```powershell
$env:PINTEREST_SCOPES = "user_accounts:read,boards:read,boards:write,pins:read,pins:write"
pinterest-mcp login
$env:PINTEREST_ENABLE_WRITES = "1"
```

Configure the running client or HTTP server with this write setting. Keep deletes disabled until specifically needed. Inspect every affected board, section and Pin before deletion, including any contained Pins; assume the action is permanent, and do not rely on this API to restore deleted content. The deletion confirmation field is a technical safeguard, **not** proof of approval by a person. Configure your MCP client to ask for confirmation before deleting boards, sections or Pins, publishing content, changing visibility, or following an account. Verify uncertain outcomes by reading before retrying a write; do not blindly repeat it.

## Configuration reference

| Variable | Default | Purpose |
|---|---|---|
| `PINTEREST_ACCESS_TOKEN` | unset | An existing OAuth API token; takes precedence over stored tokens |
| `PINTEREST_CLIENT_ID` | unset | App ID for login/refresh |
| `PINTEREST_CLIENT_SECRET` | unset | App secret for login/refresh |
| `PINTEREST_SCOPES` | `user_accounts:read,boards:read,pins:read` | Comma- or space-separated OAuth scopes on login |
| `PINTEREST_REDIRECT_URI` | `http://127.0.0.1:37891/callback` | Exact pre-registered loopback redirect for login |
| `PINTEREST_CONFIG_DIR` | OS-specific private config directory | Absolute custom location for local OAuth files |
| `PINTEREST_ENABLE_WRITES` | unset | Set to `1` to allow writes |
| `PINTEREST_ENABLE_DELETES` | unset | Set to `1` with writes to allow confirmed delete operations |
| `PINTEREST_MEDIA_DIR` | unset | Dedicated absolute export folder for optional video upload, with writes enabled |
| `MCP_HTTP_PORT` | `3333` | Streamable HTTP loopback port |
| `MCP_HTTP_TOKEN` | required for HTTP | Independent bearer secret of 32–512 ASCII base64url characters |

Local credential locations: Unix-like systems use `$XDG_CONFIG_HOME/pinterest-mcp` if configured, otherwise `~/.config/pinterest-mcp`; Windows uses `%LOCALAPPDATA%\pinterest-mcp`. The OAuth record is `oauth.json`. Unix files have owner-only permissions; Windows uses current-user DPAPI protection and requires the OS user-bound Windows PowerShell/DPAPI service. Never place the directory inside a repo or shared folder.

Run `pinterest-mcp logout` to remove the **local saved** OAuth token. This does not unset an environment token or revoke your Pinterest grant. To fully disconnect, stop all running MCP processes, clear `PINTEREST_ACCESS_TOKEN` if set, and revoke the app's access in Pinterest. Rotate the independent HTTP bearer if a client or configuration is lost.

## Troubleshooting

| Symptom | Next step |
|---|---|
| 401 from Pinterest | Check expiration; supply app credentials for refresh or run login again |
| 403 from Pinterest | Check app approval, OAuth scopes, target permissions and feature restrictions |
| 429 | Respect rate limits; reduce calls, wait as indicated by Pinterest, and retry only when safe |
| Empty boards or Pins | Verify profile, pagination bookmark, scope and access tier |
| Callback cannot bind | Ensure port 37891 is free or register another exact loopback URI and set `PINTEREST_REDIRECT_URI` |
| OAuth store busy after a process crash | Stop **all** Pinterest MCP processes first, then remove only the stale empty `oauth.lock` directory; restart |
| HTTP 401 / 403 at local server | Use the independent bearer, literal 127.0.0.1 endpoint and a supported local client |
| Stdio connection fails | Check Node version, actual command path and inherited env; read stderr, not stdout, for diagnostics |

## Tests and boundaries

`npm test` exercises the local implementation without requiring a live Pinterest account. Provider authorization, production publication and permissions need separate verification with your own approved app. Installing or launching this package is not the same as authorizing an account. There are no credentials, account snapshots or live tokens bundled in the package.

See [SECURITY.md](../SECURITY.md) for the trust model.

## References

- [Pinterest API v5](https://developers.pinterest.com/docs/api/v5/introduction/)
- [Pinterest OAuth / scopes](https://developers.pinterest.com/docs/getting-started/set-up-authentication-and-authorization/)
- [Pinterest API access tiers](https://developers.pinterest.com/docs/key-concepts/access-tiers/)
- [Pinterest API descriptions](https://github.com/pinterest/api-description) and [official API Quickstart](https://github.com/pinterest/api-quickstart)
- [Pinterest rate limits](https://developers.pinterest.com/docs/reference/rate-limits/)
- [Pinterest guidance on deleting boards](https://help.pinterest.com/en/article/archive-or-delete-a-board) and [editing or deleting Pins](https://help.pinterest.com/en/article/edit-or-delete-a-pin)
- [MCP TypeScript SDK v1](https://ts.sdk.modelcontextprotocol.io/server)
- [MCP Streamable HTTP and stdio specification](https://modelcontextprotocol.io/specification/2025-11-25/basic/transports)
- [Pinterest MCP reference implementation (N-Graves)](https://github.com/N-Graves/pinterest-mcp-server)
- [Pinterest MCP reference implementation (Fydel Tools)](https://github.com/Fydel-Tools/pinterest-mcp-server)

This is an independent implementation informed by the API specification and public MCP examples, not an official Pinterest product. The provider's terms and authorization restrictions apply.
