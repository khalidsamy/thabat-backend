const test = require('node:test');
const assert = require('node:assert');

// express and express-rate-limit are runtime dependencies; this test is skipped
// in a checkout that has not installed them, and runs wherever they exist.
let express = null;
try {
  express = require('express');
} catch {
  express = null;
}

const skip = express ? false : 'express is not installed in this checkout';

const withServer = async (fn) => {
  const http = require('node:http');
  const limiter = require('../src/middleware/authRateLimit');
  const app = express();
  app.use(express.json());
  app.post('/login', limiter, limiter.authEmailLimiter, (req, res) => {
    if (req.body.password === 'right') return res.json({ success: true });
    return res.status(401).json({ success: false, message: 'Invalid credentials' });
  });
  const server = http.createServer(app);
  await new Promise((r) => server.listen(0, r));
  const post = (body, ip) =>
    new Promise((resolve) => {
      const data = JSON.stringify(body);
      const req = http.request(
        {
          host: '127.0.0.1',
          port: server.address().port,
          path: '/login',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Content-Length': Buffer.byteLength(data),
            'X-Forwarded-For': ip,
          },
        },
        (res) => {
          let b = '';
          res.on('data', (c) => (b += c));
          res.on('end', () => resolve({ status: res.statusCode, body: b }));
        }
      );
      req.end(data);
    });
  try {
    await fn(post);
  } finally {
    server.close();
  }
};

test('ten failed attempts pass, the eleventh is limited', { skip }, async () => {
  await withServer(async (post) => {
    const codes = [];
    for (let i = 0; i < 11; i++) {
      const r = await post({ email: 'victim@example.com', password: 'wrong' }, '203.0.113.9');
      codes.push(r.status);
      if (i === 0) assert.strictEqual(r.body, '{"success":false,"message":"Invalid credentials"}');
      if (i === 10) assert.match(r.body, /كبير من المحاولات/);
    }
    assert.deepStrictEqual(codes, [401, 401, 401, 401, 401, 401, 401, 401, 401, 401, 429]);
  });
});

test('another email or another address keeps its own budget', { skip }, async () => {
  await withServer(async (post) => {
    for (let i = 0; i < 11; i++) {
      await post({ email: 'victim@example.com', password: 'wrong' }, '203.0.113.9');
    }
    const otherEmail = await post({ email: 'other@example.com', password: 'wrong' }, '203.0.113.9');
    const otherIp = await post({ email: 'victim@example.com', password: 'wrong' }, '198.51.100.4');
    assert.strictEqual(otherEmail.status, 401);
    assert.strictEqual(otherIp.status, 401);
  });
});

test('successful logins do not spend the budget', { skip }, async () => {
  await withServer(async (post) => {
    for (let i = 0; i < 15; i++) {
      const r = await post({ email: 'good@example.com', password: 'right' }, '203.0.113.77');
      assert.strictEqual(r.status, 200);
    }
    const codes = [];
    for (let i = 0; i < 11; i++) {
      const r = await post({ email: 'good@example.com', password: 'nope' }, '203.0.113.77');
      codes.push(r.status);
    }
    assert.strictEqual(codes[9], 401);
    assert.strictEqual(codes[10], 429);
  });
});

test('one email tried from many addresses is capped per email', { skip }, async () => {
  await withServer(async (post) => {
    const codes = [];
    for (let i = 0; i < 32; i++) {
      const r = await post({ email: 'target@example.com', password: 'wrong' }, `198.51.100.${i + 1}`);
      codes.push(r.status);
    }
    assert.strictEqual(codes[29], 401, 'thirty attempts are allowed');
    assert.strictEqual(codes[30], 429, 'the thirty-first is stopped');
    const otherEmail = await post({ email: 'bystander@example.com', password: 'wrong' }, '198.51.100.250');
    assert.strictEqual(otherEmail.status, 401, 'another account is untouched');
  });
});
