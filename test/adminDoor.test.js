/**
 * The door as a server: what it answers, and what it refuses to reveal.
 *
 * The database is stubbed rather than reached, so these run anywhere. What they
 * prove is the shape of the surface: nothing mounted without its environment, no
 * product name on the page, 404 for everything unknown, the same answer for every
 * kind of wrong, and headers that stop the page loading or framing anything.
 */
const test = require('node:test');
const assert = require('node:assert');
const { once } = require('node:events');

process.env.ADMIN_SECRET = 'test-admin-secret-that-is-long-enough-32';

const { buildAdminApp } = require('../src/admin/app');
const { adminMountPath } = require('../src/admin/mount');
const AdminIdentity = require('../src/models/AdminIdentity.model');
const { cookieFor, clearCookie } = require('../src/admin/session');

const withNoAdmin = () => {
  const original = AdminIdentity.findOne;
  AdminIdentity.findOne = () => ({ select: async () => null });
  return () => { AdminIdentity.findOne = original; };
};

const startServer = async () => {
  const app = buildAdminApp();
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const { port } = server.address();
  return { server, base: `http://127.0.0.1:${port}` };
};

test('with no environment, no path is mounted at all', () => {
  assert.equal(adminMountPath({}), null);
  assert.equal(adminMountPath({ ADMIN_PATH: '/x-ops-abc' }), null, 'a path alone is not enough');
  assert.equal(adminMountPath({ ADMIN_SECRET: 'x'.repeat(40) }), null, 'a secret alone is not enough');
  assert.equal(adminMountPath({ ADMIN_PATH: '/x-ops-abc', ADMIN_SECRET: 'short' }), null, 'a short secret is refused');
  assert.equal(adminMountPath({ ADMIN_PATH: 'x-ops-abc', ADMIN_SECRET: 'x'.repeat(40) }), null, 'the path must start with a slash');
  assert.equal(adminMountPath({ ADMIN_PATH: '/x-ops-abc', ADMIN_SECRET: 'x'.repeat(40) }), '/x-ops-abc');
});

test('the login page carries no product name and nothing from another origin', async () => {
  const { server, base } = await startServer();

  try {
    const response = await fetch(`${base}/`);
    const body = await response.text();

    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /text\/html/);
    assert.equal(body.includes('ثبات'), false, 'the page must not name the product');
    assert.equal(/https?:\/\//.test(body), false, 'the page must not reference another origin');

    const csp = response.headers.get('content-security-policy');
    assert.match(csp, /default-src 'none'/);
    assert.match(csp, /frame-ancestors 'none'/);
    assert.match(csp, /script-src 'nonce-/);
    assert.equal(response.headers.get('cache-control').includes('no-store'), true);
    assert.equal(response.headers.get('referrer-policy'), 'no-referrer');
  } finally {
    server.close();
  }
});

test('every unknown path is an empty 404, whatever the method', async () => {
  const { server, base } = await startServer();

  try {
    for (const [method, path] of [['GET', '/nope'], ['POST', '/api/nope'], ['GET', '/api/login'], ['DELETE', '/']]) {
      const response = await fetch(`${base}${path}`, { method });
      const body = await response.text();

      assert.equal(response.status, 404, `${method} ${path}`);
      assert.equal(body, '', `${method} ${path} answered with a body`);
    }
  } finally {
    server.close();
  }
});

test('a request from another origin gets the same 404 as a wrong path', async () => {
  const { server, base } = await startServer();

  try {
    const response = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ username: 'a', password: 'b' }),
    });

    assert.equal(response.status, 404);
  } finally {
    server.close();
  }
});

test('with no admin identity, a login answers like a wrong passphrase', async () => {
  const restore = withNoAdmin();
  const { server, base } = await startServer();

  try {
    const response = await fetch(`${base}/api/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: 'owner', password: 'whatever' }),
    });
    const body = await response.json();

    assert.equal(response.status, 401);
    assert.equal(body.ok, false);
    assert.equal(body.ticket, undefined, 'no ticket is ever handed out on a failure');
  } finally {
    server.close();
    restore();
  }
});

test('the second step refuses a ticket it did not sign', async () => {
  const { server, base } = await startServer();

  try {
    for (const ticket of ['', 'made-up', 'a.b']) {
      const response = await fetch(`${base}/api/verify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ticket, code: '123456' }),
      });

      assert.equal(response.status, 401, `ticket ${ticket}`);
      assert.equal((await response.json()).ok, false);
    }
  } finally {
    server.close();
  }
});

test('the session cookie is HttpOnly, strict, path-scoped and secure in production', () => {
  const cookie = cookieFor('token-value', { path: '/x-ops-abc', secure: true });

  assert.match(cookie, /^thabat_ops=token-value/);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Strict/);
  assert.match(cookie, /Path=\/x-ops-abc/);
  assert.match(cookie, /Secure/);
  assert.match(cookie, /Max-Age=28800/);

  const cleared = clearCookie({ path: '/x-ops-abc', secure: false });
  assert.match(cleared, /Max-Age=0/);
  assert.equal(cleared.includes('Secure'), false);
});
