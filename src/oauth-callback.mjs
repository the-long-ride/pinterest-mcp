// One-shot loopback listener that receives the Pinterest authorization code.
import { timingSafeEqual } from 'node:crypto';
import { createServer } from 'node:http';
import { AuthError, clean } from './auth-common.mjs';

const DEFAULT_REDIRECT = 'http://127.0.0.1:37891/callback';

export function redirectFor(env) {
  const value = env.PINTEREST_REDIRECT_URI || DEFAULT_REDIRECT;
  let u;
  try {
    u = new URL(value);
  } catch {}
  if (
    !u ||
    u.protocol !== 'http:' ||
    u.hostname !== '127.0.0.1' ||
    !u.port ||
    u.port === '0' ||
    u.username ||
    u.password ||
    u.search ||
    u.hash ||
    u.href !== value
  ) {
    throw new AuthError(
      'Register an exact http://127.0.0.1:PORT/path and set PINTEREST_REDIRECT_URI to that URI.',
    );
  }
  return u;
}

export function receiveCode(redirect, url, state, opts) {
  const timeoutMs = opts.timeoutMs ?? 180000;
  return new Promise((resolve, reject) => {
    let done = false,
      timer;
    function settle(err, code) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      if (srv.listening) {
        srv.close();
        srv.closeIdleConnections();
      }
      if (err) reject(err);
      else resolve(code);
    }
    const srv = createServer({ headersTimeout: 10000, requestTimeout: 10000 }, (req, res) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.setHeader('Connection', 'close');
      const send = (status, msg) => {
        res.writeHead(status);
        res.end(msg);
      };
      if (
        done ||
        req.method !== 'GET' ||
        req.headers.host !== redirect.host ||
        req.url?.split('?')[0] !== redirect.pathname
      )
        return send(404, 'Not found.');
      const q = new URL(req.url, redirect).searchParams;
      const actual = Buffer.from(q.get('state') ?? ''),
        expected = Buffer.from(state);
      if (
        q.getAll('state').length !== 1 ||
        actual.length !== expected.length ||
        !timingSafeEqual(actual, expected)
      ) {
        return send(400, 'Invalid authorization state. Use the link from your terminal.');
      }
      if (q.has('error')) {
        send(400, 'Authorization was declined.');
        return settle(new AuthError('Pinterest authorization was declined.'));
      }
      const code = q.get('code');
      if (q.getAll('code').length !== 1 || !clean(code))
        return send(400, 'Missing or invalid authorization code.');
      send(
        200,
        'Authorization received. Return to your terminal to check the result. You can close this tab.',
      );
      settle(null, code);
    });
    srv.on('connection', (socket) => {
      socket.setTimeout(10000, () => socket.destroy());
    });
    srv.once('error', () =>
      settle(
        new AuthError(
          'Cannot start the local OAuth callback. Check the redirect port is available.',
        ),
      ),
    );
    srv.listen(Number(redirect.port), redirect.hostname, () => {
      timer = setTimeout(() => {
        settle(new AuthError('Pinterest sign-in timed out. Run login again.'));
        srv.closeAllConnections();
      }, timeoutMs);
      const show =
        opts.onAuthorizationUrl ??
        ((value) =>
          process.stderr.write(
            'Open this URL in your browser to authorize Pinterest:\n' + value + '\n',
          ));
      Promise.resolve()
        .then(() => show(url.href))
        .catch(() => settle(new AuthError('Could not present the sign-in URL.')));
    });
  });
}
