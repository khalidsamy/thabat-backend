#!/usr/bin/env node
/**
 * The one-time script that creates the admin identity.
 *
 * Run it by hand, on a machine that can reach the database:
 *
 *   ADMIN_SECRET=... MONGO_URI=... node scripts/seed-admin.mjs
 *
 * It is built so it cannot run by accident. It needs a terminal, because the
 * passphrase is typed and never piped or echoed. It needs ADMIN_SECRET and
 * MONGO_URI in the environment. It refuses to run if an admin identity already
 * exists. And it does nothing until the word CREATE is typed out in full.
 *
 * It prints the authenticator secret and the eight recovery codes once, and
 * nothing else. Write them down before closing the terminal: there is no way to
 * show them again, and the only recovery after that is seeding the door anew.
 */
import mongoose from 'mongoose';
import readline from 'node:readline';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

const CONFIRM = 'CREATE';

const fail = (message) => {
  console.error(`\n  ✖ ${message}\n`);
  process.exit(1);
};

const line = () => '─'.repeat(64);

const ask = (rl, question) =>
  new Promise((resolve) => rl.question(question, (answer) => resolve(answer)));

/** Read without echoing: the passphrase never appears on screen or in history. */
const askHidden = (question) =>
  new Promise((resolve) => {
    let buffer = '';

    process.stdout.write(question);
    const onData = (char) => {
      const text = char.toString('utf8');
      if (text === '\n' || text === '\r' || text === '\u0004') {
        process.stdin.removeListener('data', onData);
        process.stdin.setRawMode(false);
        process.stdin.pause();
        process.stdout.write('\n');
        resolve(buffer);
        return;
      }
      if (text === '\u0003') {
        process.stdout.write('\n');
        process.exit(130);
      }
      if (text === '\u007f') {
        buffer = buffer.slice(0, -1);
        return;
      }
      buffer += text;
    };
    process.stdin.resume();
    process.stdin.setRawMode(true);
    process.stdin.on('data', onData);
  });

const main = async () => {
  if (!process.stdin.isTTY) {
    fail('This has to be run in a terminal. It will not take a passphrase from a pipe.');
  }
  if (!process.env.MONGO_URI) fail('MONGO_URI is not set.');
  if (!process.env.ADMIN_SECRET || String(process.env.ADMIN_SECRET).length < 32) {
    fail('ADMIN_SECRET is not set, or is shorter than 32 characters.');
  }

  const { seedAdmin, CONFIRMATION, MIN_PASSPHRASE } = require('../src/admin/seed.js');

  console.log(`\n${line()}\n  Creating the admin identity for Thabat.\n${line()}`);
  console.log('  This runs once. It refuses if an identity already exists.\n');

  const rl = readline.createInterface({ input: process.stdin, output: process.stdout });

  const username = (await ask(rl, '  Username: ')).trim().toLowerCase();
  rl.close();

  const passphrase = await askHidden(`  Passphrase (at least ${MIN_PASSPHRASE} characters, not shown): `);
  const again = await askHidden('  Same passphrase again: ');

  if (passphrase !== again) fail('The two passphrases are not the same. Nothing was created.');

  const rl2 = readline.createInterface({ input: process.stdin, output: process.stdout });
  const confirmation = (await ask(rl2, `  Type ${CONFIRMATION} to confirm: `)).trim();
  rl2.close();

  await mongoose.connect(process.env.MONGO_URI);

  let result;
  try {
    result = await seedAdmin({ username, passphrase, confirmation });
  } catch (error) {
    await mongoose.disconnect();
    fail(error.message);
  }

  await mongoose.disconnect();

  const grouped = result.secret.match(/.{1,4}/g).join(' ');

  console.log(`\n${line()}\n  Done. These are shown once.\n${line()}`);
  console.log('\n  1. In your authenticator app choose "enter a setup key" and type:\n');
  console.log(`     ${grouped}\n`);
  console.log('     Type: time based, 6 digits, 30 seconds.');
  console.log('     If your app takes a link instead, this is it:\n');
  console.log(`     ${result.otpauth}\n`);
  console.log('  2. Recovery codes, each works once:\n');
  for (const code of result.recoveryCodes) console.log(`     ${code}`);
  console.log(`\n  Username: ${result.username}`);
  console.log(`\n${line()}`);
  console.log('  Write both down now. Nothing here can be shown again.');
  console.log(`${line()}\n`);
};

main().catch((error) => fail(error.message));
