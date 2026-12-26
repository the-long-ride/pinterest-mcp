# Setup guide

How to connect this Pinterest MCP server to Claude Code on Windows. Commands are for PowerShell. Replace `C:\path\to\pinterest-mcp` with the folder where you keep this project. See `docs/reference.md` for macOS/Linux, HTTP mode and every setting.

## 1. What you need

- Node.js 22.12.0 or later (`node -v`)
- Claude Code (`claude --version`)
- A verified Pinterest business account

## 2. Create a Pinterest app

1. Open <https://developers.pinterest.com/apps/> and request Trial access. Pinterest reviews the request. The app name can't contain "Pinterest".
2. Once approved, open Manage → Configure → Redirect URIs and add exactly:

   ```text
   http://127.0.0.1:37891/callback
   ```

3. Note the app ID and app secret. Never commit the secret or paste it into a chat.

## 3. Install

```powershell
cd C:\path\to\pinterest-mcp
npm ci
```

## 4. Log in to Pinterest

```powershell
$env:PINTEREST_CLIENT_ID = Read-Host "App ID"
$env:PINTEREST_CLIENT_SECRET = ([pscredential]::new('app',(Read-Host "App secret" -AsSecureString))).GetNetworkCredential().Password
node bin/pinterest-mcp.mjs login
```

Open the printed link and approve within 3 minutes. Success looks like `Pinterest authorization saved locally.` The token is saved, encrypted for your Windows user, in `%LOCALAPPDATA%\pinterest-mcp`.

## 5. Connect Claude Code

Run this once:

```powershell
claude mcp add pinterest -s user -- node C:/path/to/pinterest-mcp/bin/pinterest-mcp.mjs stdio
```

Then start `claude` from the terminal used in step 4. It needs the app ID and secret whenever the saved token has to be refreshed, so set both again in any new terminal.

## 6. Check that it works

In Claude Code, run `/mcp` and confirm `pinterest` is connected. Then try:

- "Show my Pinterest profile"
- "List my Pinterest boards"

## 7. Allow changes (optional)

The server is read-only by default. To create and edit boards and Pins, log in again with write permissions, then start `claude` from the same terminal:

```powershell
$env:PINTEREST_SCOPES = "user_accounts:read,boards:read,boards:write,pins:read,pins:write"
node bin/pinterest-mcp.mjs login
$env:PINTEREST_ENABLE_WRITES = "1"
```

| Also want | Set |
|---|---|
| Delete tools | `$env:PINTEREST_ENABLE_DELETES = "1"`. Deleting a board also deletes its Pins. |
| Video upload | `$env:PINTEREST_MEDIA_DIR` to the full path of a folder holding only the MP4s to upload (32 MiB each at most) |
| Search your own Pins | Add `boards:read_secret,pins:read_secret` to `PINTEREST_SCOPES` before login |

## Good to know

- With Trial access, only you can see the Pins and boards you create. Apply for Standard access to publish.
- Search covers your own Pins and boards, not all of Pinterest.
- Results, including follower names, go to your AI client. Only use the server with data you are allowed to share with it.

## Problems

| You see | Do this |
|---|---|
| `Cannot start the local OAuth callback` | Close whatever is using port 37891, then log in again |
| `Set PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET` | Set both as in step 4, then restart `claude` |
| `Saved credentials belong to another Pinterest app` | Use the original app ID, or log in again |
| HTTP 401 | Log in again |
| HTTP 403 | Check app approval and permissions |
| `OAuth store is busy` | Stop every Pinterest MCP process, then delete the empty folder `%LOCALAPPDATA%\pinterest-mcp\oauth.lock` |

To disconnect, run `node bin/pinterest-mcp.mjs logout` and `claude mcp remove pinterest -s user`, then revoke the app's access in your Pinterest settings.

## Working on the code

```powershell
npm test
npm run lint
npm run test:coverage
```

`docs/architecture-rules.md` explains the checks. `docs/specs/INDEX.md` explains how the code works.
