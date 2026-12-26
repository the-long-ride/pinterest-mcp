import assert from 'node:assert/strict';
import { test } from 'node:test';
import { randomBytes } from 'node:crypto';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { request } from 'node:http';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { BODY_LIMIT, parsePort, startHttp } from '../src/server.mjs';

const cli = fileURLToPath(new URL('../bin/pinterest-mcp.mjs', import.meta.url));
const clientInfo = { name: 'fixture-client', version: '1.0' };
const secret = randomBytes(32).toString('hex');
const token = 'fixture-only-pinterest-token';
const env = { MCP_HTTP_TOKEN: secret, PINTEREST_ACCESS_TOKEN: token };
const route = 'https://api.pinterest.com/v5/user_account';

function mockProfile(url, options) {
  assert.equal(String(url), route);
  assert.equal(options.method ?? 'GET', 'GET');
  assert.equal(new Headers(options.headers).get('Authorization'), 'Bearer ' + token);
  return Response.json({ username: 'fixture-reader' });
}

async function getServer(t, extra = {}) {
  const http = await startHttp({ env, port: 0, ...extra });
  t.after(
    () =>
      new Promise((resolve, reject) => {
        http.close((err) => (err ? reject(err) : resolve()));
        http.closeAllConnections();
      }),
  );
  return new URL('http://127.0.0.1:' + http.address().port + '/mcp');
}

async function readFixture(t, transport) {
  const client = new Client(clientInfo);
  await client.connect(transport);
  t.after(() => client.close());
  const { tools } = await client.listTools();
  assert.ok(tools.some((tool) => tool.name === 'pinterest_get_profile'));
  const result = await client.callTool({
    name: 'pinterest_get_profile',
    arguments: {},
  });
  assert.notEqual(result.isError, true, JSON.stringify(result));
  assert.match(JSON.stringify(result.content), /fixture-reader/);
}

test(
  'real CLI stdio: SDK initialize/list/call on fixture account',
  { timeout: 15_000 },
  async (t) => {
    const dir = await mkdtemp(join(tmpdir(), 'pinterest-mcp-smoke-'));
    t.after(() => rm(dir, { recursive: true, force: true }));
    const preload = join(dir, 'fixture.mjs');
    const code =
      'import assert from "node:assert/strict";const token=' +
      JSON.stringify(token) +
      ';const route=' +
      JSON.stringify(route) +
      ';globalThis.fetch=' +
      mockProfile.toString() +
      ';';
    await writeFile(preload, code);
    await readFixture(
      t,
      new StdioClientTransport({
        command: process.execPath,
        args: ['--import', pathToFileURL(preload).href, cli, 'stdio'],
        env: { PINTEREST_ACCESS_TOKEN: token },
        stderr: 'pipe',
      }),
    );
  },
);

test(
  'Streamable HTTP: SDK initialize/list/call via authenticated loopback',
  { timeout: 15_000 },
  async (t) => {
    const url = await getServer(t, { fetchImpl: mockProfile });
    const transport = new StreamableHTTPClientTransport(url, {
      requestInit: { headers: { Authorization: 'Bearer ' + secret } },
    });
    await readFixture(t, transport);
    assert.equal(transport.sessionId, undefined);
  },
);

async function raw(url, { method = 'POST', path = '/mcp', headers = {}, body, mayReset } = {}) {
  return new Promise((resolve, reject) => {
    const r = request(
      url.origin + path,
      {
        method,
        headers: {
          Authorization: 'Bearer ' + secret,
          'Content-Type': 'application/json',
          Accept: 'application/json, text/event-stream',
          ...headers,
        },
      },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: Buffer.concat(chunks).toString(),
          }),
        );
      },
    );
    // The server closes oversized uploads early, so Windows may reset before the 413 is read.
    r.on('error', (e) =>
      mayReset && e.code === 'ECONNRESET'
        ? resolve({ status: 413, headers: {}, body: '' })
        : reject(e),
    );
    if (Array.isArray(body)) {
      for (const chunk of body) r.write(chunk);
      r.end();
    } else r.end(body);
  });
}

test('HTTP validates credentials, origin, host, path, body size/type and stateless methods', async (t) => {
  const url = await getServer(t, {
    fetchImpl: () => assert.fail('unexpected account call'),
  });
  for (const scenario of [
    [{ headers: { Authorization: '' } }, 401],
    [{ headers: { Authorization: 'Bearer ' + token } }, 401],
    [{ headers: { Origin: 'https://another.example' } }, 403],
    [{ headers: { Origin: 'null' } }, 403],
    [{ headers: { Host: 'other.invalid' } }, 403],
    [{ method: 'GET' }, 405],
    [{ method: 'DELETE' }, 405],
    [{ method: 'OPTIONS' }, 405],
    [{ path: '/elsewhere' }, 404],
    [{ path: '/mcp?access_token=redacted' }, 404],
    [{ headers: { 'Content-Type': 'text/plain' }, body: '{}' }, 415],
    [{ headers: { 'Content-Encoding': 'gzip' }, body: '{}' }, 415],
    [{ body: 'bad-json' }, 400],
    [{ body: 'null' }, 400],
    [{ body: '[]' }, 400],
    [{ body: ' '.repeat(BODY_LIMIT + 1) }, 413],
    [{ body: [' '.repeat(2048), ' '.repeat(BODY_LIMIT)] }, 413],
  ]) {
    const [input, expected] = scenario;
    const { status, headers, body } = await raw(url, { ...input, mayReset: expected === 413 });
    assert.equal(status, expected);
    assert.equal(headers['access-control-allow-origin'], undefined);
    assert.ok(!body.includes(secret) && !body.includes(token));
  }
  const msg = JSON.stringify({
    jsonrpc: '2.0',
    method: 'notifications/initialized',
  });
  const accepted = await raw(url, {
    body: msg,
    headers: { Origin: url.origin },
  });
  assert.equal(accepted.status, 202);
  assert.equal(accepted.body, '');
});

test('HTTP refuses short, invalid or reused keys and invalid ports', async () => {
  for (const e of [
    {},
    { MCP_HTTP_TOKEN: 'short' },
    { MCP_HTTP_TOKEN: 'x '.repeat(30) },
    { MCP_HTTP_TOKEN: secret, PINTEREST_ACCESS_TOKEN: secret },
    { MCP_HTTP_TOKEN: secret, PINTEREST_CLIENT_SECRET: secret },
  ]) {
    await assert.rejects(startHttp({ env: e, port: 0 }), /MCP_HTTP_TOKEN/);
  }
  for (const p of [-1, 65536, '+300', '0x10', 'port', '3.5'])
    assert.throws(() => parsePort(p), /Port must/);
});
