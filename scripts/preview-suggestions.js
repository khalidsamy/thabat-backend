#!/usr/bin/env node
/**
 * The suggestion box, running locally with sample data, for looking at rather
 * than for keeping.
 *
 * It boots an in-memory database (nothing touches the real one), seeds one admin
 * identity, one account and a handful of suggestions, then starts the app and
 * signs in through the real door so it can print a session cookie for a browser.
 * Nothing here is deployed and nothing here is reachable from outside the
 * machine.
 *
 *   node scripts/preview-suggestions.js
 *
 * It prints the two URLs, the passphrase, the authenticator secret and the cookie
 * for the current thirty seconds. Ctrl-C stops it and throws the database away.
 */
process.env.NODE_ENV = process.env.NODE_ENV || 'development';
process.env.JWT_SECRET = process.env.JWT_SECRET || 'preview-jwt-secret-not-for-anywhere';
process.env.ADMIN_SECRET = process.env.ADMIN_SECRET || 'preview-admin-secret-that-is-long-enough-32';
process.env.ADMIN_PATH = process.env.ADMIN_PATH || '/x-ops-preview';
process.env.ADMIN_PREVIEW = '1';
process.env.ADMIN_RATE_MAX = process.env.ADMIN_RATE_MAX || '5000';
process.env.SUGGEST_RATE_MAX = process.env.SUGGEST_RATE_MAX || '50';

const mongoose = require('mongoose');
const { MongoMemoryServer } = require('mongodb-memory-server');

const { seedAdmin } = require('../src/admin/seed');
const { totp } = require('../src/admin/core/totp');
const User = require('../src/models/User.model');
const Suggestion = require('../src/models/Suggestion.model');

const PASSPHRASE = 'preview-passphrase-for-the-suggestion-box';
const PORT = Number(process.env.PORT) || 4319;
const ADMIN = process.env.ADMIN_PATH;

const ago = (minutes) => new Date(Date.now() - minutes * 60 * 1000);

const seedSuggestions = async (account) => {
  await Suggestion.create([
    {
      body: 'ياريت يبقى فيه تنبيه يومي لورد المراجعة، بنسى أفتح التطبيق وأنا مشغول',
      verdict: 'clean',
      state: 'new',
      createdAt: ago(24),
    },
    {
      body: 'أقترح زر لتشغيل التلاوة من غير ما أقفل الشاشة، عشان أسمع وأنا ماشي',
      user: account._id,
      userName: account.name,
      verdict: 'clean',
      state: 'new',
      createdAt: ago(95),
    },
    {
      body: 'الخط في صفحة القراءة صغير أوي على الموبايل، وبيتعب العين بالليل',
      verdict: 'clean',
      state: 'read',
      createdAt: ago(60 * 26),
      readAt: ago(60 * 20),
    },
    {
      body: 'الموقع بطيء زي الكلب، صلحوه بقى',
      verdict: 'held',
      severity: 'mild',
      matches: ['ar.insult'],
      state: 'new',
      createdAt: ago(8),
    },
    {
      body: 'اقتراح قديم: خلوا فيه ختمة جماعية للورد اليومي',
      verdict: 'clean',
      state: 'archived',
      createdAt: ago(60 * 24 * 9),
      readAt: ago(60 * 24 * 8),
      archivedAt: ago(60 * 24 * 7),
    },
  ]);
};

const main = async () => {
  const mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  await Suggestion.init();

  const admin = await seedAdmin({
    username: 'owner',
    passphrase: PASSPHRASE,
    confirmation: 'CREATE',
  });

  const account = await User.create({
    name: 'أحمد مصطفى',
    email: 'ahmed@example.com',
    passwordHash: 'preview-only-not-a-real-hash',
  });

  await seedSuggestions(account);

  const app = require('../src/app');
  const server = app.listen(PORT, '127.0.0.1');
  const base = `http://127.0.0.1:${PORT}`;

  // Sign in the way the owner would, so the cookie printed here is one the door
  // actually issued.
  const login = await fetch(`${base}${ADMIN}/api/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ username: admin.username, password: PASSPHRASE }),
  });
  const { ticket } = await login.json();

  const verify = await fetch(`${base}${ADMIN}/api/verify`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ ticket, code: totp(admin.secret) }),
  });
  const cookie = (verify.headers.getSetCookie() || [])[0] || '';

  console.log('');
  console.log('  ثبات · صندوق الاقتراحات (معاينة محلية، قاعدة بيانات في الذاكرة)');
  console.log('');
  console.log(`  الصفحة العامة : ${base}/suggestions`);
  console.log(`  صندوق الوارد  : ${base}${ADMIN}/suggestions`);
  console.log(`  اسم المستخدم  : ${admin.username}`);
  console.log(`  العبارة       : ${PASSPHRASE}`);
  console.log(`  مفتاح التطبيق : ${admin.secret}`);
  console.log(`  كود الآن      : ${totp(admin.secret)}`);
  console.log(`  كوكي الجلسة   : ${cookie.split(';')[0]}`);
  console.log('');

  const stop = async () => {
    server.close();
    await mongoose.disconnect();
    await mongo.stop();
    process.exit(0);
  };

  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
};

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
