// HTTP and file boundaries for the fixed Pinterest v5 operations in tools.mjs.
import { constants as fsConstants } from 'node:fs';
import { lstat, realpath, open } from 'node:fs/promises';
import { isAbsolute, join } from 'node:path';
import { AuthError } from './auth-common.mjs';

const API = 'https://api.pinterest.com/v5';
const MAX_RESPONSE = 2 * 1024 * 1024;
const MAX_VIDEO = 32 * 1024 * 1024;
const SIGNED_UPLOAD_ORIGIN = 'https://pinterest-media-upload.s3-accelerate.amazonaws.com';
const UPLOAD_FIELDS = new Set([
  'Content-Type',
  'key',
  'policy',
  'x-amz-algorithm',
  'x-amz-credential',
  'x-amz-date',
  'x-amz-security-token',
  'x-amz-signature',
]);
const unknownOutcome = ' The write may have succeeded. Inspect Pinterest before retrying.';

export class PinterestError extends Error {}

async function jsonResponse(response) {
  if (response.status === 204) return { success: true };
  const size = response.headers.get('content-length');
  if (size && Number(size) > MAX_RESPONSE) {
    await response.body?.cancel();
    throw new PinterestError(
      'Pinterest response exceeded 2 MiB. Request a smaller page or narrower filters.',
    );
  }
  const reader = response.body?.getReader();
  if (!reader) throw new PinterestError('Missing Pinterest response.');
  let bytes = 0;
  const chunks = [];
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.length;
      if (bytes > MAX_RESPONSE) {
        await reader.cancel();
        throw new PinterestError(
          'Pinterest response exceeded 2 MiB. Request a smaller page or narrower filters.',
        );
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  if (!bytes) throw new PinterestError('Pinterest returned an empty JSON response.');
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new PinterestError('Pinterest did not return valid JSON.');
  }
}

function statusError(status, retry) {
  const messages = {
    400: 'Check the selected fields, dates and media.',
    401: 'Reauthorize with the local login command or replace your access token.',
    403: 'Check app approval, OAuth scopes, account role and ownership.',
    404: 'Resource does not exist or is not accessible.',
    409: 'Refresh the resource before retrying.',
    429: 'Rate limited. Wait before retrying.',
  };
  // Never echo upstream messages: they can contain credential or private request data.
  return (
    'Pinterest HTTP ' +
    status +
    '. ' +
    (messages[status] || 'Pinterest rejected or could not complete the request.') +
    (status === 429 && /^\d{1,8}$/.test(retry ?? '') ? ' Retry after ' + retry + ' seconds.' : '')
  );
}

export function makePinterestClient({
  getAccessToken,
  fetchImpl = globalThis.fetch,
  env = process.env,
}) {
  if (typeof getAccessToken !== 'function') throw new TypeError('getAccessToken is required.');
  async function request(method, path, { query = {}, body, repeatKeys = [] } = {}) {
    if (
      !['GET', 'POST', 'PATCH', 'DELETE'].includes(method) ||
      !/^\/(?:[A-Za-z0-9_%+-]+\/)*[A-Za-z0-9_%+-]+$/.test(path) ||
      /%(?!2B)|\/\//i.test(path)
    )
      throw new PinterestError('Invalid API route.');
    const url = new URL(API + path);
    for (const [key, v] of Object.entries(query)) {
      if (v === undefined) continue;
      if (Array.isArray(v) && repeatKeys.includes(key))
        for (const x of v) url.searchParams.append(key, String(x));
      else url.searchParams.set(key, Array.isArray(v) ? v.join(',') : String(v));
    }
    const data = body === undefined ? undefined : JSON.stringify(body);
    if (data && Buffer.byteLength(data) > 2 * 1024 * 1024)
      throw new PinterestError('Request body exceeds 2 MiB; use image_url for large images.');
    let token;
    try {
      token = await getAccessToken();
    } catch (error) {
      throw new PinterestError(
        'No usable Pinterest token. ' +
          (error instanceof AuthError
            ? error.message
            : 'Set PINTEREST_ACCESS_TOKEN or run the local login command.'),
      );
    }
    if (typeof token !== 'string' || !token || /[\s\x00-\x1f\x7f]/.test(token))
      throw new PinterestError('No usable Pinterest token. Configure it locally.');
    const write = method !== 'GET';
    let response;
    try {
      response = await fetchImpl(url, {
        method,
        headers: {
          Authorization: 'Bearer ' + token,
          Accept: 'application/json',
          ...(data !== undefined ? { 'Content-Type': 'application/json' } : {}),
        },
        body: data,
        redirect: 'error',
        signal: AbortSignal.timeout(25_000),
      });
    } catch {
      throw new PinterestError(
        'Pinterest connection failed or timed out.' + (write ? unknownOutcome : ''),
      );
    }
    if (!response.ok) {
      const msg = statusError(response.status, response.headers.get('retry-after'));
      await response.body?.cancel().catch(() => {});
      throw new PinterestError(msg + (write && response.status >= 500 ? unknownOutcome : ''));
    }
    try {
      return await jsonResponse(response);
    } catch (error) {
      throw new PinterestError(
        (error instanceof PinterestError
          ? error.message
          : 'Pinterest response could not be read.') + (write ? unknownOutcome : ''),
      );
    }
  }

  async function uploadVideo(filename) {
    const dir = env.PINTEREST_MEDIA_DIR;
    if (env.PINTEREST_ENABLE_WRITES !== '1' || !dir || !isAbsolute(dir))
      throw new PinterestError(
        'Set PINTEREST_ENABLE_WRITES=1 and PINTEREST_MEDIA_DIR to an absolute dedicated export folder.',
      );
    if (!/^[A-Za-z0-9][A-Za-z0-9 _.-]{0,115}\.mp4$/i.test(filename) || filename.includes('..'))
      throw new PinterestError('Supply one simple .mp4 filename, not a path.');
    let file;
    try {
      const source = join(await realpath(dir), filename);
      const before = await lstat(source);
      if (!before.isFile() || before.isSymbolicLink() || before.nlink !== 1) throw 0;
      const h = await open(
        source,
        fsConstants.O_RDONLY | (fsConstants.O_NOFOLLOW ?? 0) | (fsConstants.O_NONBLOCK ?? 0),
      );
      try {
        const stat = await h.stat();
        if (
          !stat.isFile() ||
          stat.dev !== before.dev ||
          stat.ino !== before.ino ||
          stat.nlink !== 1 ||
          stat.size < 12 ||
          stat.size > MAX_VIDEO
        )
          throw 0;
        // Bounded even if someone grows the selected file while we read.
        file = Buffer.alloc(stat.size);
        let offset = 0;
        while (offset < file.length) {
          const { bytesRead } = await h.read(file, offset, file.length - offset, offset);
          if (!bytesRead) throw 0;
          offset += bytesRead;
        }
        if (file.toString('ascii', 4, 8) !== 'ftyp') throw 0;
      } finally {
        await h.close();
      }
    } catch {
      throw new PinterestError(
        'Not a readable regular MP4 (12 bytes to 32 MiB) in the configured export folder.',
      );
    }
    const record = await request('POST', '/media', {
      body: { media_type: 'video' },
    });
    // Only the documented Pinterest upload bucket is allowed; no account authorization header on this second request.
    let target;
    try {
      target = new URL(record?.upload_url);
    } catch {}
    if (
      !target ||
      target.origin !== SIGNED_UPLOAD_ORIGIN ||
      target.pathname !== '/' ||
      target.username ||
      target.password ||
      target.search ||
      target.hash ||
      !/^\d+$/.test(record?.media_id ?? '') ||
      !record?.upload_parameters ||
      typeof record.upload_parameters !== 'object'
    )
      throw new PinterestError('Unrecognized upload target or registration; no file was sent.');
    const form = new FormData();
    for (const [k, v] of Object.entries(record.upload_parameters)) {
      if (!UPLOAD_FIELDS.has(k) || typeof v !== 'string' || v.length > 12288)
        throw new PinterestError('Unrecognized upload field; no file was sent.');
      form.append(k, v);
    }
    if (!form.has('key') || !form.has('policy') || !form.has('x-amz-signature'))
      throw new PinterestError('Incomplete signed upload; no file was sent.');
    form.append('file', new Blob([file], { type: 'video/mp4' }), filename);
    try {
      const res = await fetchImpl(target, {
        method: 'POST',
        body: form,
        redirect: 'error',
        signal: AbortSignal.timeout(120_000),
      });
      await res.body?.cancel().catch(() => {});
      if (!res.ok) throw new Error();
    } catch {
      throw new PinterestError(
        'Upload was not confirmed. Check media_id ' + record.media_id + ' before retrying.',
      );
    }
    return {
      media_id: record.media_id,
      uploaded: true,
      next: 'Use pinterest_get_media to check for processing success before creating a video Pin.',
    };
  }
  return { request, uploadVideo };
}

// Media API can include short-lived third-party credentials. Never put those in an MCP tool result.
export function withoutUploadCredentials(value) {
  if (Array.isArray(value)) return value.map(withoutUploadCredentials);
  if (value && typeof value === 'object')
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => k !== 'upload_parameters' && k !== 'upload_url')
        .map(([k, v]) => [k, withoutUploadCredentials(v)]),
    );
  return value;
}
