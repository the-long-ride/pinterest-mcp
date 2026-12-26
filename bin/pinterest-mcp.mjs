#!/usr/bin/env node
import { AuthError, login, logout } from '../src/auth.mjs';
import { parsePort, startHttp, startStdio } from '../src/server.mjs';
import { version } from '../src/version.mjs';

const help = `pinterest-mcp ${version} — personal Pinterest MCP server

Usage: pinterest-mcp [stdio | http [--port NUMBER] | login | logout | --help]

stdio       Default. MCP on stdin/stdout; no banner. Start from an MCP client.
http        Streamable HTTP POST at http://127.0.0.1:3333/mcp (MCP_HTTP_PORT).
            Pass Authorization: Bearer with a separate MCP_HTTP_TOKEN (32–512
            base64url characters, generate randomly). No public-network or
            multi-user deployment; no hosted-client OAuth discovery.
login       Sign into Pinterest via a browser on this computer. Set
            PINTEREST_CLIENT_ID, PINTEREST_CLIENT_SECRET and register the
            exact PINTEREST_REDIRECT_URI (http://127.0.0.1:37891/callback
            by default). Set PINTEREST_SCOPES before login for extra grants.
logout      Remove local stored credentials; does not revoke Pinterest grant.

Alternatively set PINTEREST_ACCESS_TOKEN locally. Never use it as the MCP
HTTP token. Writes and deletes default off. For permissions see README.md.
`;
const [verb = 'stdio', ...args] = process.argv.slice(2);
try {
  const httpPort = verb === 'http' && args.length === 2 && args[0] === '--port';
  if (args.length && !httpPort) throw new Error('Unexpected arguments. Use --help.');
  if (['--help', '-h', 'help'].includes(verb)) process.stdout.write(help);
  else if (['--version', '-v'].includes(verb)) process.stdout.write(version + '\n');
  else if (verb === 'login') {
    await login();
    process.stderr.write('Pinterest authorization saved locally.\n');
  } else if (verb === 'logout') {
    await logout();
    process.stderr.write('Local stored credentials cleared.\n');
  } else if (verb === 'stdio') await startStdio();
  else if (verb === 'http') {
    const http = await startHttp({
      port: httpPort ? parsePort(args[1]) : undefined,
    });
    process.stderr.write('Listening on http://127.0.0.1:' + http.address().port + '/mcp\n');
    const stop = () => {
      http.close();
      http.closeAllConnections();
    };
    process.once('SIGTERM', stop);
    process.once('SIGINT', stop);
  } else throw new Error('Unknown command. Use --help.');
} catch (e) {
  // No stack, request/response contents, env values, or OAuth secrets.
  const detail =
    e?.code === 'EADDRINUSE'
      ? 'Loopback port is already in use.'
      : verb === 'login' || verb === 'logout'
        ? e instanceof AuthError
          ? e.message
          : 'Authorization command failed. Check app settings, local private storage and network access.'
        : /^(Set MCP_HTTP_TOKEN |Port must be |Unexpected arguments|Unknown command)/.test(
              e.message,
            )
          ? e.message
          : 'Could not start MCP server.';
  process.stderr.write('pinterest-mcp: ' + detail + '\n');
  process.exitCode = 1;
}
