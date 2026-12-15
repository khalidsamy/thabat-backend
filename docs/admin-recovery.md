# Getting back into the owner's door

Written for the person who runs this server, not for a browser. Every route here
needs the server or the repository; none of it is reachable from the web, and
none of it lets anyone skip the second step from a browser.

## What the door is made of

- `ADMIN_PATH` and `ADMIN_SECRET` in the environment. Without both, the admin app
  is not mounted at all.
- One document in the `adminidentities` collection: the username, a bcrypt
  passphrase hash, the authenticator secret sealed with `ADMIN_SECRET`, and eight
  single-use recovery codes stored only as hashes.
- Sessions in `adminsessions`, holding a hash of the cookie token, an idle
  deadline and an absolute one.

## The ordinary way back in

1. **Lost the authenticator app, still have the recovery codes.** Use one at step
   two instead of the six digits. Each code works once. Eight were printed when
   the door was seeded, and nothing can show them again.
2. **Forgot the passphrase, still have the codes.** The codes are the second step
   only; step one still needs the passphrase. If that is gone too, go to the
   break-glass below.
3. **Locked out for a while.** Five wrong passphrases inside fifteen minutes shut
   the door for fifteen minutes, then an hour, then a day. Nothing needs doing but
   waiting; the counter is on the admin document, so restarting the server does
   not clear it.

## Break-glass: seeding the door again

This needs the database URI and `ADMIN_SECRET`, on a machine that can reach the
database. It is the only way back when both the passphrase and every recovery code
are gone.

```bash
# 1. Look at what is there (read-only).
mongosh "$MONGO_URI" --quiet --eval 'db.adminidentities.find({}, {username: 1, lastLoginAt: 1})'

# 2. Remove the identity. This is the step that makes the door unusable until
#    step 3, so do it when you can finish the job.
mongosh "$MONGO_URI" --quiet --eval 'db.adminidentities.deleteMany({})'

# 3. Seed it again, from a terminal on the repository.
ADMIN_SECRET=... MONGO_URI=... node scripts/seed-admin.mjs
```

The script refuses to run while an identity exists, asks for the passphrase
without echoing it, requires the word `CREATE` to be typed in full, and prints the
new authenticator secret and eight recovery codes exactly once. Write them down
before closing the terminal.

What this costs:

- Every existing session stops working: sessions are looked up through the
  identity, and there is no identity until step 3 finishes.
- The old authenticator entry and any unused recovery codes are dead. Remove the
  old entry from the app.
- Nothing else is touched. Announcements and the change log are separate
  collections and are not involved.

## What not to do

- Do not add a route, a query parameter or an environment flag that skips the
  second step. The door has exactly one way in, and a bypass in the code is a
  bypass for anyone who finds it.
- Do not rotate `ADMIN_SECRET` casually: the authenticator secret is sealed with
  it, so a new value makes the stored secret unreadable and step two fails for
  everyone. Rotating it means re-seeding as above.
- Do not edit the `adminchanges` collection to fix history. It is append-only by
  design; if a line is wrong, the fix is a new line.

## After any recovery

- Confirm the door opens, then run the dashboard once so the health check is
  fresh.
- Revoke what is stale: sessions end themselves within eight hours at most, and
  "log out everywhere" on the dashboard ends them immediately.
- If recovery happened because a device was lost rather than forgotten, treat the
  codes as compromised: re-seed so a fresh set exists.
