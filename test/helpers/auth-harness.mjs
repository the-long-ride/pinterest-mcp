import assert from 'node:assert/strict';
import * as fs from 'node:fs/promises';
import { createServer } from 'node:net';
import os from 'node:os';
import path from 'node:path';

export const now = () => 1_850_000_000_000;
export const entries = {
  access_token: 'test-access',
  refresh_token: 'test-refresh',
  token_type: 'bearer',
  expires_in: 9000,
};
export const ok = (data = entries) => new Response(JSON.stringify(data), { status: 200 });
export async function opts(t) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'pin-account-'));
  t.after(() => fs.rm(dir, { force: true, recursive: true }));
  const s = createServer();
  await new Promise((resolve, reject) => s.once('error', reject).listen(0, '127.0.0.1', resolve));
  const { port } = s.address();
  await new Promise((r) => s.close(r));
  const env = {
    PINTEREST_CONFIG_DIR: dir,
    PINTEREST_CLIENT_ID: 'test-app',
    PINTEREST_CLIENT_SECRET: 'test-secret',
    PINTEREST_REDIRECT_URI: 'http://127.0.0.1:' + port + '/callback',
  };
  return {
    env,
    now,
    fetchImpl: async () => ok(),
    onAuthorizationUrl: accept,
    timeoutMs: 5000,
  };
}
export function callback(auth, code = 'test-code') {
  const url = new URL(auth);
  const redirect = new URL(url.searchParams.get('redirect_uri'));
  redirect.search = new URLSearchParams({
    code,
    state: url.searchParams.get('state'),
  });
  return redirect;
}
export async function accept(auth) {
  const r = await fetch(callback(auth));
  assert.equal(r.status, 200);
  await r.text();
}
