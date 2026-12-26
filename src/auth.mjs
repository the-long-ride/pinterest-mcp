// Local personal-account OAuth; never register these operations as MCP tools.
import { randomBytes } from 'node:crypto';
import * as fs from 'node:fs/promises';
import { AuthError, clean } from './auth-common.mjs';
import { config, ensureStore, readStored, save, withLock } from './credential-store.mjs';
import { receiveCode, redirectFor } from './oauth-callback.mjs';

export { AuthError };

const TOKEN = 'https://api.pinterest.com/v5/oauth/token';
const AUTHORIZE = 'https://www.pinterest.com/oauth/';
const DEFAULT_SCOPES = 'user_accounts:read,boards:read,pins:read';

function app(env) {
  const id = env.PINTEREST_CLIENT_ID,
    secret = env.PINTEREST_CLIENT_SECRET;
  if (!clean(id) || id.includes(':') || !clean(secret))
    throw new AuthError('Set PINTEREST_CLIENT_ID and PINTEREST_CLIENT_SECRET for OAuth.');
  return { id, secret };
}

async function exchange(opts, client, fields, previous = null) {
  const { fetchImpl = globalThis.fetch, now = Date.now } = opts;
  let response;
  try {
    response = await fetchImpl(TOKEN, {
      method: 'POST',
      redirect: 'error',
      signal: AbortSignal.timeout(15000),
      headers: {
        Authorization: 'Basic ' + Buffer.from(client.id + ':' + client.secret).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
        Accept: 'application/json',
      },
      body: new URLSearchParams(fields),
    });
  } catch {
    throw new AuthError('Pinterest OAuth token endpoint was unreachable. Check network access.');
  }
  // Never reflect upstream response bodies, which can contain tokens or codes.
  if (!response.ok)
    throw new AuthError(
      'Pinterest OAuth request was not accepted (HTTP ' +
        response.status +
        '). Check app settings or sign in again.',
    );
  let data;
  try {
    data = await response.json();
  } catch {
    throw new AuthError('Pinterest returned an invalid OAuth response.');
  }
  if (
    !data ||
    !clean(data.access_token) ||
    typeof data.expires_in !== 'number' ||
    !Number.isFinite(data.expires_in) ||
    data.expires_in <= 0 ||
    (data.token_type && String(data.token_type).toLowerCase() !== 'bearer') ||
    (data.refresh_token != null && !clean(data.refresh_token))
  )
    throw new AuthError('Pinterest returned an incomplete OAuth response.');
  return {
    version: 1,
    client_id: client.id,
    access_token: data.access_token,
    refresh_token: data.refresh_token ?? previous?.refresh_token ?? null,
    expires_at: now() + data.expires_in * 1000,
  };
}

export async function login(opts = {}) {
  const env = opts.env ?? process.env,
    s = config(env),
    client = app(env);
  const redirect = redirectFor(env);
  const scopes = [...new Set((env.PINTEREST_SCOPES ?? DEFAULT_SCOPES).trim().split(/[\s,]+/))];
  if (!scopes.length || !scopes.every((x) => /^[a-z][a-z0-9_]*:[a-z][a-z0-9_]*$/.test(x))) {
    throw new AuthError(
      'PINTEREST_SCOPES must be a comma- or space-separated list of Pinterest OAuth scopes.',
    );
  }
  const state = randomBytes(32).toString('base64url');
  const u = new URL(AUTHORIZE);
  u.search = new URLSearchParams({
    client_id: client.id,
    redirect_uri: redirect.href,
    response_type: 'code',
    scope: scopes.join(','),
    state,
  });
  await ensureStore(s);
  const code = await receiveCode(redirect, u, state, opts);
  return withLock(s, async () => {
    const record = await exchange(opts, client, {
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirect.href,
      continuous_refresh: 'true',
    });
    await save(s, record);
  });
}

export async function getAccessToken(opts = {}) {
  const env = opts.env ?? process.env;
  if (env.PINTEREST_ACCESS_TOKEN !== undefined) {
    if (!clean(env.PINTEREST_ACCESS_TOKEN))
      throw new AuthError('PINTEREST_ACCESS_TOKEN is empty or malformed.');
    return env.PINTEREST_ACCESS_TOKEN;
  }
  const s = config(env),
    now = opts.now ?? Date.now;
  await ensureStore(s);
  const usable = (record) => {
    if (!record)
      throw new AuthError('No Pinterest credentials. Run login, or set PINTEREST_ACCESS_TOKEN.');
    if (env.PINTEREST_CLIENT_ID && env.PINTEREST_CLIENT_ID !== record.client_id)
      throw new AuthError('Saved credentials belong to another Pinterest app. Run login again.');
    return record.expires_at > now() + 60000;
  };
  const cached = await readStored(s);
  if (usable(cached)) return cached.access_token;
  return withLock(s, async () => {
    const latest = await readStored(s);
    if (usable(latest)) return latest.access_token;
    if (!latest.refresh_token) throw new AuthError('Pinterest token expired. Run login again.');
    const client = app(env);
    const record = await exchange(
      opts,
      client,
      { grant_type: 'refresh_token', refresh_token: latest.refresh_token },
      latest,
    );
    await save(s, record);
    return record.access_token;
  });
}

export async function logout(opts = {}) {
  const s = config(opts.env ?? process.env);
  await ensureStore(s);
  await withLock(s, () => fs.rm(s.file, { force: true }));
}
