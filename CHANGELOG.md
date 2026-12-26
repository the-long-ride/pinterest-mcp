# Changelog

Each release needs a `## x.y.z – YYYY-MM-DD` section here. The release workflow copies it to the GitHub release page.

## 0.1.0 – 2026-12-27

First public release.

- 36 tools for boards, sections, Pins, search, analytics, trends and optional video upload, using the official Pinterest API v5.
- Local stdio transport, plus Streamable HTTP limited to your own computer and protected by its own token.
- Pinterest login and logout from the command line, with automatic token refresh and encrypted storage on Windows.
- Read-only by default. Writes and deletes are separate opt-ins, and every delete needs confirmation.
- Clear reasons when login or token refresh fails.
- A setup prompt for AI agents in the README, a Windows guide and a full reference.
