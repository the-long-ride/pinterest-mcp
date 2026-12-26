# Pinterest MCP

Let your AI agent work with your own Pinterest account: browse boards and Pins, check analytics and, if you allow it, create and edit them.

It runs on your computer and uses the official Pinterest API. It starts read-only. This is an unofficial project, not made or endorsed by Pinterest.

## Before you start

- [Node.js](https://nodejs.org) 22.12.0 or later, and Git
- A Pinterest business account
- A Pinterest developer app:
  1. Request Trial access at [developers.pinterest.com/apps](https://developers.pinterest.com/apps/). Pinterest reviews each request.
  2. Once approved, add `http://127.0.0.1:37891/callback` under Manage → Configure → Redirect URIs.
  3. Keep the app ID and app secret ready.

## Set up with your AI agent

Paste this into an agent that can run commands on your computer, such as Claude Code, Codex or Cursor:

```text
Set up the Pinterest MCP server from https://github.com/the-long-ride/pinterest-mcp for me.

1. Check that Git and Node.js 22.12.0 or later are installed. If not, tell me what to install and stop.
2. Ask me where to put the project, then clone it there and run: npm ci --omit=dev
3. Read README.md and docs/reference.md in the project.
4. Ask whether I have an approved Pinterest developer app with this redirect URI:
   http://127.0.0.1:37891/callback
   If not, explain how to create one and stop.
5. Never ask me to paste my app secret or any token into this chat, and never write them to a file
   in a repository. Give me the commands for my operating system from "Authorize your account" in
   docs/reference.md, using "node <absolute project path>/bin/pinterest-mcp.mjs login". I will run
   them in my own terminal and tell you when it says the authorization was saved.
6. Add an MCP server named "pinterest" to your own MCP settings, without removing my other servers:
   command: node
   args: ["<absolute project path>/bin/pinterest-mcp.mjs", "stdio"]
   It also needs PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET in its environment to renew the
   login. Tell me how to provide them privately in this app.
7. Keep it read-only. Do not turn on writes or deletes unless I ask.
8. Tell me how to restart or reload you. Then call pinterest_get_profile and pinterest_list_boards
   to check that it works, and show me the result.
```

Prefer to do it yourself? Follow the [manual setup](docs/reference.md#manual-setup), or the [Windows and Claude Code guide](guideline.md).

## Try it

- "Show my Pinterest profile"
- "List my boards"
- "Which of my Pins got the most saves in the last 90 days?"
- "Rank my boards by impressions"

## Allow changes

The server can't change anything until you turn it on:

| To allow | Log in with write scopes, then set |
|---|---|
| Creating and editing boards and Pins | `PINTEREST_ENABLE_WRITES=1` |
| Deleting too | `PINTEREST_ENABLE_DELETES=1` as well |

Deleting a board also deletes its Pins. See [scopes and safeguards](docs/reference.md#read-write-and-deletion-safeguards) for the exact steps.

## Good to know

- With Trial access, only you can see what you create.
- Search covers your own Pins and boards, not all of Pinterest.
- Results go to your AI agent's provider, including names of followers.

## More

[Full reference](docs/reference.md) · [Troubleshooting](docs/reference.md#troubleshooting) · [Security](SECURITY.md) · [How the code works](docs/specs/INDEX.md) · [Changelog](CHANGELOG.md) · [Releasing](docs/releasing.md)

[MIT license](LICENSE). The Pinterest API description has its own [notice](THIRD_PARTY_NOTICES.md).
