import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';
import { registerTools } from './tools.mjs';
import { version } from './version.mjs';
import { getAccessToken as fromLocalCredentials } from './auth.mjs';

export const BODY_LIMIT = 1_048_576;
const LOOPBACK = '127.0.0.1';

export function createPinterestServer({
  env = process.env,
  getAccessToken,
  fetchImpl = globalThis.fetch,
} = {}) {
  const server = new McpServer({ name: 'pinterest-mcp', version });
  registerTools(server, {
    env,
    getAccessToken: getAccessToken ?? (() => fromLocalCredentials({ env })),
    fetchImpl,
  });
  return server;
}

export async function startStdio(deps, stdin = process.stdin, stdout = process.stdout) {
  const server = createPinterestServer(deps);
  const transport = new StdioServerTransport(stdin, stdout, {
    maxBufferSize: BODY_LIMIT,
  });
  await server.connect(transport);
  stdin.once('end', () => {
    void server.close();
  });
  return server;
}

function fail(res, status, message, close = false) {
  if (res.headersSent || res.destroyed) return;
  if (close) res.setHeader('Connection', 'close');
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(
    JSON.stringify({
      jsonrpc: '2.0',
      id: null,
      error: { code: -32000, message },
    }),
  );
}

function authorized(req, secret) {
  const raw = req.headersDistinct.authorization;
  if (!raw || raw.length !== 1 || !raw[0].startsWith('Bearer ')) return false;
  const candidate = Buffer.from(raw[0].slice(7), 'utf8');
  return candidate.length === secret.length && timingSafeEqual(candidate, secret);
}

// No Express body parser: authentication and length limits precede allocation.
async function readRpc(req, res) {
  if (Number(req.headers['content-length']) > BODY_LIMIT) {
    fail(res, 413, 'Request body too large.', true);
    return;
  }
  let size = 0;
  const chunks = [];
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    size += chunk.length;
    if (size > BODY_LIMIT) {
      fail(res, 413, 'Request body too large.', true);
      return;
    }
    chunks.push(chunk);
  }
  let body;
  try {
    body = JSON.parse(
      new TextDecoder('utf-8', { fatal: true }).decode(Buffer.concat(chunks, size)),
    );
  } catch {
    fail(res, 400, 'Invalid JSON.');
    return;
  }
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    fail(res, 400, 'Expected one JSON-RPC message.');
    return;
  }
  return body;
}

export function parsePort(input = '3333') {
  if (!/^(0|[1-9]\d{0,4})$/.test(String(input)) || Number(input) > 65535) {
    throw new Error('Port must be an integer from 0 to 65535.');
  }
  return Number(input);
}

export async function startHttp({ port, env = process.env, ...deps } = {}) {
  port = parsePort(port ?? env.MCP_HTTP_PORT ?? '3333');
  const token = env.MCP_HTTP_TOKEN;
  if (
    !/^[A-Za-z0-9_-]{32,512}$/.test(token ?? '') ||
    token === env.PINTEREST_ACCESS_TOKEN ||
    token === env.PINTEREST_CLIENT_SECRET
  ) {
    throw new Error(
      'Set MCP_HTTP_TOKEN to an independent 32–512 character base64url secret. Do not use Pinterest credentials.',
    );
  }
  const secret = Buffer.from(token);
  const handle = async (req, res) => {
    // Never honor proxy headers, never reflect origins, and reject requests routed
    // through arbitrary public DNS names even when they resolve to loopback.
    const expected = LOOPBACK + ':' + http.address().port;
    const normalized = new URL('http://' + expected);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    const origin = req.headersDistinct.origin;
    if (
      req.headersDistinct.host?.length !== 1 ||
      (req.headers.host !== expected && req.headers.host !== normalized.host) ||
      (origin && (origin.length !== 1 || origin[0] !== normalized.origin))
    ) {
      fail(res, 403, 'Untrusted Host or Origin.', true);
      return;
    }
    if (req.url !== '/mcp') {
      fail(res, 404, 'Not found.', true);
      return;
    }
    if (!authorized(req, secret)) {
      res.setHeader('WWW-Authenticate', 'Bearer realm="local-pinterest-mcp"');
      fail(res, 401, 'Valid MCP bearer required.', true);
      return;
    }
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST');
      fail(res, 405, 'Only POST is supported.', true);
      return;
    }
    if (
      req.headers['content-type']?.split(';')[0]?.trim().toLowerCase() !== 'application/json' ||
      (req.headers['content-encoding'] && req.headers['content-encoding'] !== 'identity')
    ) {
      fail(res, 415, 'Send uncompressed application/json.', true);
      return;
    }
    const body = await readRpc(req, res);
    if (!body || res.destroyed) return;
    const server = createPinterestServer({ env, ...deps });
    const transport = new StreamableHTTPServerTransport({
      sessionIdGenerator: undefined,
      enableJsonResponse: true,
    });
    const cleanup = () => {
      void server.close().catch(() => {});
    };
    res.once('close', cleanup);
    try {
      await server.connect(transport);
      await transport.handleRequest(req, res, body);
    } catch {
      cleanup();
      if (res.headersSent) res.destroy();
      else fail(res, 500, 'MCP request failed.', true);
    }
  };
  const http = createServer(
    { headersTimeout: 10_000, requestTimeout: 30_000, maxHeaderSize: 16_384 },
    (req, res) => {
      handle(req, res).catch(() => fail(res, 500, 'MCP request failed.', true));
    },
  );
  http.keepAliveTimeout = 5_000;
  http.maxRequestsPerSocket = 200;
  await new Promise((resolve, reject) => {
    http.once('error', reject);
    http.listen(port, LOOPBACK, () => {
      http.off('error', reject);
      resolve();
    });
  });
  return http;
}
