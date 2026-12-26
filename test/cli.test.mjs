import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { version as packageVersion } from '../src/version.mjs';
import { opts } from './helpers/auth-harness.mjs';

const cli = fileURLToPath(new URL('../bin/pinterest-mcp.mjs', import.meta.url));
const httpToken = 'a'.repeat(43);

async function run(args, env = {}) {
  const c = spawn(process.execPath, [cli, ...args], {
    env: { ...process.env, MCP_HTTP_TOKEN: undefined, ...env },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  c.stdout.on('data', (chunk) => (stdout += chunk));
  c.stderr.on('data', (chunk) => (stderr += chunk));
  const code = await new Promise((resolve, reject) =>
    c.once('error', reject).once('close', resolve),
  );
  return { code, stdout, stderr };
}

test('help and version print to stdout', async () => {
  const [help, version] = await Promise.all([run(['--help']), run(['--version'])]);
  assert.equal(help.code, 0);
  assert.ok(help.stdout.startsWith('pinterest-mcp ' + packageVersion));
  assert.match(help.stdout, /Usage: pinterest-mcp/);
  assert.deepEqual([version.code, version.stdout], [0, packageVersion + '\n']);
});
test('bad commands, arguments, ports and missing HTTP token explain themselves', async () => {
  const cases = [
    [['nonsense'], /Unknown command/],
    [['stdio', 'extra'], /Unexpected arguments/],
    [['http', '--port', 'abc'], /Port must be/],
    [['http'], /Set MCP_HTTP_TOKEN/],
  ];
  const results = await Promise.all(cases.map(([args]) => run(args)));
  results.forEach(({ code, stderr }, i) => {
    assert.equal(code, 1);
    assert.match(stderr, cases[i][1]);
  });
});
test('http reports a port that is already in use', async (t) => {
  const blocker = createServer();
  await new Promise((resolve) => blocker.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((r) => blocker.close(r)));
  const port = String(blocker.address().port);
  const { code, stderr } = await run(['http', '--port', port], { MCP_HTTP_TOKEN: httpToken });
  assert.equal(code, 1);
  assert.match(stderr, /port is already in use/);
});
test('http announces its loopback address', async () => {
  const c = spawn(process.execPath, [cli, 'http', '--port', '0'], {
    env: { ...process.env, MCP_HTTP_TOKEN: httpToken },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  const line = await new Promise((resolve) => c.stderr.once('data', (d) => resolve(String(d))));
  const closed = new Promise((resolve) => c.once('close', resolve));
  c.kill();
  await closed;
  assert.match(line, /Listening on http:\/\/127\.0\.0\.1:\d+\/mcp/);
});
test('logout succeeds with nothing saved', async (t) => {
  const { env } = await opts(t);
  const { code, stderr } = await run(['logout'], env);
  assert.equal(code, 0);
  assert.match(stderr, /credentials cleared/);
});
