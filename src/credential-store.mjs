// Private on-disk OAuth record: location, permissions, DPAPI and cross-process lock.
import { randomBytes } from 'node:crypto';
import { constants as fsFlags } from 'node:fs';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { AuthError, clean } from './auth-common.mjs';

const MAX = 65536;
const win = process.platform === 'win32';
const notFound = (e) => e?.code === 'ENOENT';

export function config(env) {
  const base = win
    ? env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local')
    : env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config');
  const dir = env.PINTEREST_CONFIG_DIR || path.join(base, 'pinterest-mcp');
  if (!path.isAbsolute(dir))
    throw new AuthError('PINTEREST_CONFIG_DIR must be an absolute private directory.');
  return {
    dir,
    file: path.join(dir, 'oauth.json'),
    lock: path.join(dir, 'oauth.lock'),
  };
}

function privateStat(st, directory = false) {
  const owner = typeof process.getuid === 'function' ? process.getuid() : null;
  return (
    (directory ? st.isDirectory() : st.isFile() && st.nlink === 1 && st.size <= MAX) &&
    (win || (!(st.mode & 0o077) && st.uid === owner))
  );
}

export async function ensureStore(s) {
  await fs.mkdir(s.dir, { mode: 0o700, recursive: true });
  if (!privateStat(await fs.lstat(s.dir), true)) {
    throw new AuthError(
      'OAuth storage must be a private, user-owned directory (0700 on Unix), not a link.',
    );
  }
}

// Windows POSIX modes do not enforce file privacy. DPAPI CurrentUser protects
// the token material at rest. No secret is passed on a command line, in a URL,
// or via a diagnostic string. Failure is fatal; there is no plaintext fallback.
function dpapi(operation, input) {
  const root = process.env.SystemRoot || 'C:\\Windows';
  const exe = path.join(root, 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const op = operation === 'protect' ? 'Protect' : 'Unprotect';
  // No cmdlets: the first one makes PowerShell scan every installed module, which can take over 15 s.
  const script =
    "$ErrorActionPreference='Stop';[void][Reflection.Assembly]::Load('System.Security, Version=4.0.0.0, Culture=neutral, PublicKeyToken=b03f5f7f11d50a3a');" +
    '$b=[Convert]::FromBase64String([Console]::In.ReadToEnd());' +
    '$r=[System.Security.Cryptography.ProtectedData]::' +
    op +
    '($b,$null,[System.Security.Cryptography.DataProtectionScope]::CurrentUser);' +
    '[Console]::Out.Write([Convert]::ToBase64String($r))';
  return new Promise((resolve, reject) => {
    const child = spawn(exe, ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', script], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'ignore'],
      env: {
        SystemRoot: root,
        USERPROFILE: os.homedir(),
        TEMP: os.tmpdir(),
        TMP: os.tmpdir(),
      },
    });
    const timeout = setTimeout(() => child.kill(), 15000);
    const out = [];
    let len = 0;
    const fail = () => {
      clearTimeout(timeout);
      reject(
        new AuthError('Windows user credential protection failed. Check Windows PowerShell/DPAPI.'),
      );
    };
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.stdout.on('data', (chunk) => {
      len += chunk.length;
      if (len > MAX) child.kill();
      else out.push(chunk);
    });
    child.on('close', (code) => {
      clearTimeout(timeout);
      if (code !== 0 || len === 0 || len > MAX) return fail();
      resolve(Buffer.from(Buffer.concat(out).toString('ascii'), 'base64'));
    });
    child.stdin.end(Buffer.from(input).toString('base64'));
  });
}

export async function readStored(s) {
  let fh;
  try {
    const st = await fs.lstat(s.file);
    if (!privateStat(st))
      throw new AuthError(
        'OAuth storage must be a private regular file (0600 on Unix), not a link.',
      );
    fh = await fs.open(
      s.file,
      fsFlags.O_RDONLY | (fsFlags.O_NOFOLLOW || 0) | (fsFlags.O_NONBLOCK || 0),
    );
    if (!privateStat(await fh.stat()))
      throw new AuthError('Invalid OAuth storage file permissions.');
    const raw = await fh.readFile('utf8');
    let record;
    try {
      const data = JSON.parse(raw);
      if (win) {
        if (data?.version !== 1 || typeof data.dpapi !== 'string') throw new Error();
        record = JSON.parse(
          (await dpapi('unprotect', Buffer.from(data.dpapi, 'base64'))).toString('utf8'),
        );
      } else record = data;
      if (
        record.version !== 1 ||
        !clean(record.access_token) ||
        !Number.isFinite(record.expires_at) ||
        !clean(record.client_id) ||
        (record.refresh_token != null && !clean(record.refresh_token))
      )
        throw new Error();
    } catch {
      throw new AuthError('Cannot read the saved Pinterest credentials. Run login again.');
    }
    return record;
  } catch (e) {
    if (notFound(e)) return null;
    throw e;
  } finally {
    await fh?.close();
  }
}

export async function save(s, record) {
  const json = JSON.stringify(record);
  const raw = win
    ? JSON.stringify({
        version: 1,
        dpapi: (await dpapi('protect', Buffer.from(json))).toString('base64'),
      })
    : json;
  const tmp = path.join(s.dir, 'oauth-' + randomBytes(12).toString('hex') + '.tmp');
  const file = await fs.open(tmp, 'wx', 0o600);
  try {
    try {
      await file.writeFile(raw, 'utf8');
      await file.sync();
    } finally {
      await file.close();
    }
    await fs.rename(tmp, s.file);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}

// Never break an active refresh lock: rotating OAuth tokens are single-use.
// A crash can leave oauth.lock. Stop all server/CLI processes before manually
// removing this empty directory. Waiting clients re-read disk inside the lock.
export async function withLock(s, callback) {
  const until = Date.now() + 30000;
  while (true) {
    try {
      await fs.mkdir(s.lock, { mode: 0o700 });
      break;
    } catch (e) {
      if (e.code !== 'EEXIST') throw e;
      if (Date.now() > until)
        throw new AuthError(
          'OAuth store is busy. If every Pinterest MCP process is stopped, remove the stale oauth.lock directory.',
        );
      await delay(100);
    }
  }
  try {
    return await callback();
  } finally {
    await fs.rmdir(s.lock);
  }
}
