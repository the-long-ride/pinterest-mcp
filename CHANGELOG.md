# Changelog

Each release needs a `## x.y.z – YYYY-MM-DD` section here. The release workflow copies it to the GitHub release page.

## 0.1.0 – 2026-12-27

First public release.

- 38 tools for boards, sections, Pins, search, analytics, trends and optional video upload, using the official Pinterest API v5.
- Ranking tools that find your best Pins and boards in one call.
- Short responses by default to save agent context, with `full: true` for everything Pinterest returned.
- Local stdio transport, plus Streamable HTTP limited to your own computer and protected by its own token.
- Pinterest login and logout from the command line, with automatic token refresh and encrypted storage on Windows.
- Read-only by default. Writes and deletes are separate opt-ins, and every delete needs confirmation.
- Clear reasons when login or token refresh fails.
- A setup prompt for AI agents in the README, a Windows guide and a full reference.
