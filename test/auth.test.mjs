import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createServer } from 'node:net';
import { fileURLToPath } from 'node:url';
import { AuthError, getAccessToken, login, logout } from '../src/auth.mjs';
import { accept, callback, entries, now, ok, opts } from './helpers/auth-harness.mjs';

const win = process.platform === 'win32';

test('environment override is explicit, never passed through the OAuth flow or written to disk', async () => {
  assert.equal(
    await getAccessToken({
      env: {
        PINTEREST_ACCESS_TOKEN: 'env-token',
        PINTEREST_CONFIG_DIR: 'invalid relative path',
      },
    }),
    'env-token',
  );
  await assert.rejects(
    getAccessToken({ env: { PINTEREST_ACCESS_TOKEN: 'bad\nBearer' } }),
    /malformed/,
  );
});
test('authorization uses checked callback/host/state, exact redirect and non-expanding scopes, and caches bearer', async (t) => {
  const o = await opts(t),
    calls = [];
  o.env.PINTEREST_SCOPES = 'boards:read, pins:read boards:read';
  o.fetchImpl = async (url, init) => {
    calls.push({ url, init });
    return ok();
  };
  const statuses = [];
  o.onAuthorizationUrl = async (href) => {
    const u = new URL(href);
    assert.equal(u.origin + u.pathname, 'https://www.pinterest.com/oauth/');
    assert.equal(u.searchParams.get('response_type'), 'code');
    assert.equal(u.searchParams.get('scope'), 'boards:read,pins:read');
    assert.equal(u.searchParams.get('client_id'), 'test-app');
    assert.equal(u.searchParams.get('redirect_uri'), o.env.PINTEREST_REDIRECT_URI);
    assert.equal(u.href.includes('test-secret'), false);
    assert.ok(u.searchParams.get('state').length >= 40);
    const wrong = callback(u);
    wrong.searchParams.set('state', 'wrong');
    statuses.push((await fetch(wrong)).status);
    const dup = callback(u);
    dup.searchParams.append('state', u.searchParams.get('state'));
    statuses.push((await fetch(dup)).status);
    const pathMismatch = callback(u);
    pathMismatch.pathname = '/wrong-path';
    statuses.push((await fetch(pathMismatch)).status);
    statuses.push((await fetch(callback(u), { method: 'POST' })).status);
    assert.equal(calls.length, 0);
    await accept(href);
  };
  assert.equal(await login(o), undefined);
  assert.deepEqual(statuses, [400, 400, 404, 404]);
  assert.equal(calls.length, 1);
  const { url, init } = calls[0];
  assert.equal(url, 'https://api.pinterest.com/v5/oauth/token');
  assert.equal(init.method, 'POST');
  assert.equal(
    init.headers.Authorization,
    'Basic ' + Buffer.from('test-app:test-secret').toString('base64'),
  );
  assert.equal(init.redirect, 'error');
  assert.deepEqual(Object.fromEntries(init.body), {
    grant_type: 'authorization_code',
    code: 'test-code',
    redirect_uri: o.env.PINTEREST_REDIRECT_URI,
    continuous_refresh: 'true',
  });
  assert.equal(await getAccessToken(o), 'test-access');
  assert.equal(calls.length, 1);
  const file = path.join(o.env.PINTEREST_CONFIG_DIR, 'oauth.json');
  if (win) assert.equal((await fs.readFile(file, 'utf8')).includes('test-access'), false);
  else assert.equal((await fs.stat(file)).mode & 0o777, 0o600);
});
test('local token is rotated once for simultaneous readers, no stale overwrite', async (t) => {
  const o = await opts(t);
  await login(o);
  const rotated = { ...o, now: () => now() + 9_000_000 };
  let count = 0;
  rotated.fetchImpl = async (_, init) => {
    assert.equal(init.body.get('refresh_token'), 'test-refresh');
    count++;
    return ok({
      ...entries,
      access_token: 'new-access',
      refresh_token: 'new-refresh',
    });
  };
  assert.deepEqual(await Promise.all([getAccessToken(rotated), getAccessToken(rotated)]), [
    'new-access',
    'new-access',
  ]);
  assert.equal(count, 1);
  const again = {
    ...rotated,
    now: () => now() + 18_000_000,
    fetchImpl: async (_, init) => {
      assert.equal(init.body.get('refresh_token'), 'new-refresh');
      return ok();
    },
  };
  assert.equal(await getAccessToken(again), 'test-access');
});
test('independent Node processes refresh once', async (t) => {
  const o = await opts(t);
  await login(o);
  const events = path.join(o.env.PINTEREST_CONFIG_DIR, 'requests');
  const src = `import {getAccessToken} from ${JSON.stringify(new URL('../src/auth.mjs', import.meta.url).href)};
    import {appendFile} from 'node:fs/promises';
    let token=await getAccessToken({now:()=>${now() + 9_000_000},fetchImpl:async()=>{
      await appendFile(process.env.EVENTS,'1'); await new Promise(r=>setTimeout(r,200));
      return new Response(JSON.stringify({access_token:'rotated',refresh_token:'next',expires_in:9000,token_type:'bearer'}));}});
    process.exitCode=token==='rotated'?0:1;`;
  const run = () =>
    new Promise((resolve, reject) => {
      const env = { ...process.env, ...o.env, EVENTS: events };
      delete env.PINTEREST_ACCESS_TOKEN;
      const c = spawn(process.execPath, ['--input-type=module', '--eval', src], {
        env,
        stdio: 'ignore',
      });
      c.once('error', reject);
      c.once('exit', (code) => (code === 0 ? resolve() : reject(new Error('worker failed'))));
    });
  await Promise.all([run(), run(), run()]);
  assert.equal(await fs.readFile(events, 'utf8'), '1');
});
test('denial, timeout and failed endpoint leak no credential or server error body and persist nothing', async (t) => {
  const o = await opts(t);
  let calls = 0;
  o.fetchImpl = async () => {
    calls++;
    return new Response('secret-body-leak', { status: 400 });
  };
  await assert.rejects(
    login({
      ...o,
      onAuthorizationUrl: async (auth) => {
        const u = callback(auth);
        u.searchParams.set('error', 'access_denied');
        assert.equal((await fetch(u)).status, 400);
      },
    }),
    /declined/,
  );
  await assert.rejects(login({ ...o, onAuthorizationUrl: () => {}, timeoutMs: 50 }), /timed out/);
  assert.equal(calls, 0);
  await assert.rejects(
    login(o),
    (e) => /HTTP 400/.test(e.message) && !/secret-body|test-code|test-secret/.test(e.message),
  );
  assert.deepEqual(await fs.readdir(o.env.PINTEREST_CONFIG_DIR), []);
});
test('CLI login reports why the callback could not start', async (t) => {
  const o = await opts(t),
    blocker = createServer();
  await new Promise((resolve, reject) =>
    blocker
      .once('error', reject)
      .listen(Number(new URL(o.env.PINTEREST_REDIRECT_URI).port), '127.0.0.1', resolve),
  );
  t.after(() => new Promise((r) => blocker.close(r)));
  const cli = fileURLToPath(new URL('../bin/pinterest-mcp.mjs', import.meta.url));
  const c = spawn(process.execPath, [cli, 'login'], {
    env: { ...process.env, ...o.env },
    stdio: ['ignore', 'ignore', 'pipe'],
  });
  let stderr = '';
  c.stderr.on('data', (chunk) => {
    stderr += chunk;
  });
  const code = await new Promise((resolve, reject) => {
    c.once('error', reject);
    c.once('close', resolve);
  });
  assert.equal(code, 1);
  assert.match(stderr, /Cannot start the local OAuth callback/);
  assert.doesNotMatch(stderr, /test-secret/);
});
test('declined sign-in is an AuthError, so the CLI can show it', async (t) => {
  const o = await opts(t);
  await assert.rejects(
    login({
      ...o,
      onAuthorizationUrl: async (auth) => {
        const u = callback(auth);
        u.searchParams.set('error', 'access_denied');
        await fetch(u);
      },
    }),
    (e) => e instanceof AuthError && /declined/.test(e.message),
  );
});
test('rejects missing client, external/malformed redirects, and bad scopes', async (t) => {
  const o = await opts(t);
  await assert.rejects(login({ env: {} }), /CLIENT_ID/);
  for (const uri of [
    'https://example.com/cb',
    'http://localhost:8000/cb',
    'http://127.0.0.1:8082/cb?evil=1',
    'http://127.0.0.1:0/cb',
  ]) {
    await assert.rejects(
      login({ ...o, env: { ...o.env, PINTEREST_REDIRECT_URI: uri } }),
      /Register an exact/,
    );
  }
  await assert.rejects(login({ ...o, env: { ...o.env, PINTEREST_SCOPES: '' } }), /SCOPES/);
});
test('old OAuth token belongs to its app; logout is idempotent and local', async (t) => {
  const o = await opts(t);
  await login(o);
  await assert.rejects(
    getAccessToken({
      ...o,
      env: { ...o.env, PINTEREST_CLIENT_ID: 'other-app' },
    }),
    /another Pinterest app/,
  );
  await logout(o);
  await logout(o);
  await assert.rejects(getAccessToken(o), /No Pinterest credentials/);
});
test('refuses insecure mode and linked credential file', { skip: win }, async (t) => {
  const o = await opts(t);
  await login(o);
  const dir = o.env.PINTEREST_CONFIG_DIR,
    full = path.join(dir, 'oauth.json');
  await fs.chmod(full, 0o644);
  await assert.rejects(getAccessToken(o), /private regular file/);
  await fs.chmod(full, 0o600);
  await fs.rename(full, path.join(dir, 'real.json'));
  await fs.symlink('real.json', full);
  await assert.rejects(getAccessToken(o), /private regular file/);
  await fs.chmod(dir, 0o755);
  await assert.rejects(getAccessToken(o), /private, user-owned directory/);
});
