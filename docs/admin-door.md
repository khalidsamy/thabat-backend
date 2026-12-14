# The admin door

One pattern for every project of Khalid's that has a dashboard, or gets one. It
was written for Thabat and is meant to be reused as-is, so it lives here as a
spec and not only as code. Nothing in it is specific to Thabat except the three
things listed at the end.

The purpose of the door is not to give the owner a view of people. It is to let
him run the service: is it up, is someone abusing it, does someone need help. The
default answer to "can the owner see X about a person?" is no, and the strongest
guarantee is data the surface cannot return at all.

## What the door is

- One identity, seeded by hand, that is not a user account and cannot become one.
- A passphrase, then a code from an authenticator app. Nothing else. No email, no
  SMS, no password reset link, no "sign in with" anything.
- A session that lives in the database and can be ended by deleting a row.
- A lockout that survives a server that sleeps.
- A surface mounted only when the environment says so, answering 404 to
  everything it does not recognise.

## What may sit behind it

Aggregates and operations only:

- service health, error rates, quota and storage use
- counts: accounts, new accounts per week, active per week, setup completion
- bucketed distributions with a minimum cell size, one dimension per query
- moderation of content that someone reported or a filter flagged
- abuse cases, carrying a pseudonymous handle and counters, never a profile
- support actions on one person the owner already knows about, by exact email
  match, with a step-up code
- feature switches and a maintenance banner
- the owner's own audit trail

## What may never sit behind it

Not "we choose not to show it": the API must be built so it cannot return it.

- a browsable, searchable or filterable list of people
- per-person worship, health, legal or financial data of any kind
- per-person message or conversation content, or counts that identify a person
- timestamps finer than a day on anything tied to one person
- IP addresses, device identifiers, geolocation
- emails, names or phone numbers in any list, aggregate or export
- "sign in as this user", impersonation of any kind
- CSV or bulk export of people
- notes, tags or shadow profiles about people
- any password hash, reset token or recovery code, even masked

If a future panel needs something on the second list, the answer is to change
what the product stores, not to widen the door.

## The pieces

**Identity.** One document in its own collection. No signup, no invite, no
endpoint that creates one. Every field is a hash or a sealed value, so a copy of
the database is not a copy of the way in.

**Passphrase.** bcrypt, cost 12, at least 20 characters, rejected if it is
repetitive or has edge whitespace. It is typed at a terminal during seeding, never
piped, never echoed, never stored anywhere but as a hash.

**Second factor.** TOTP, RFC 6238, 6 digits, 30 seconds, a window of one step
either side for clock drift, and the accepted time step is stored so the same code
cannot be used twice. The secret is sealed with AES-256-GCM under a key derived
from `ADMIN_SECRET`, so the database alone cannot generate codes.

**Recovery codes.** Eight, generated at seeding, shown once, stored as bcrypt
hashes, single use. They are the only way back in if the phone is lost. That is
deliberate: an email reset would put the mailbox inside the door.

**Session.** An opaque random token in an `HttpOnly`, `SameSite=Strict` cookie
scoped to the mount path, `Secure` in production, with only its hash stored. The
row carries an idle deadline (30 minutes, moved forward on use) and an absolute
one (8 hours, never moved). Signing out is revoking the row; signing out
everywhere is revoking them all. There is no token in the browser's storage and
no signing key to rotate.

**Login as two steps.** The passphrase returns a short signed ticket (5 minutes,
one purpose) and nothing else. Only the code step creates a session. A failure
answers the same message whether the passphrase was wrong, the account does not
exist, or the code was wrong.

**Lockout.** Five wrong attempts inside fifteen minutes shut the door for fifteen
minutes, then an hour, then a day. Counters live on the identity document, not in
memory, because the free server sleeps. A success resets the ladder.

**Sealed by default.** The surface is mounted only when both `ADMIN_PATH` and
`ADMIN_SECRET` are set. With either missing there is no admin app at all, so no
path answers differently from any other. The mount path is a random segment the
owner chooses, kept in the environment, never in the client and never in a
document.

**404 discipline.** Anything the door does not recognise gets an empty 404: a
wrong path, a wrong method, a request from another origin. Nothing confirms that
the door exists except a correct login.

**Headers.** `default-src 'none'`, one nonce'd inline script, `frame-ancestors
'none'`, `no-store`, `no-referrer`, `nosniff`. No fonts, scripts or images from
anywhere else, so the page cannot phone home and cannot be framed.

**Rate limits.** A ceiling on the whole surface and a tighter one on the two
secret-checking steps. The lockout is the real limit; these stop hammering before
it applies.

## The one-time seeding step

`scripts/seed-admin.mjs`, run by hand with the database in reach. It is built so
it cannot run by accident:

- it refuses to run without a terminal, so a passphrase cannot be piped in
- it refuses without `MONGO_URI` and a 32-character `ADMIN_SECRET`
- it refuses if an identity already exists, rather than overwriting one
- it does nothing until `CREATE` is typed out in full
- it prints the authenticator secret and the eight recovery codes exactly once,
  and never prints the passphrase

There is no runtime path that creates an identity: no endpoint, no flag, no
bootstrap-on-boot. Seeding needs database access, which means it needs the owner.

## The data layer

The first preview shows service health and the owner's own session, and nothing
about the people using the app. `src/admin/data/` reads the database's own health
only: the user and progress collections are not queried at all, so an omitted
number cannot come back by accident. `GET /api/health` serves the same payload
behind the session, with the same rule.

That is a decision, not an oversight. The counts were built first and then taken
back out of the page, because bucket suppression alone does not hold:

- A hidden cell next to a published total is published: 20 + 14 + 12 + 10 out of
  64 says the missing band is 8.
- Hiding a second cell leaves the pair's sum, and the label under it is a lie: two
  cells marked "under 10" that sum to 18 cannot both be under 10.
- Suppressing per response does not survive refresh: a dashboard can be compared
  with its own earlier snapshots, and small changes narrow a hidden value.

The rules that would have to hold before any count comes back are in
`src/admin/core/aggregate.js` and tested there: a minimum cell of 10, never only
one hidden cell, a part shown only when the remainder is also at least 10, a
completion total only when at least 10 people hold one, and `assertNoIdentifiers`
before anything is returned. No panel uses that module yet.

Storage is reported as what the database is using now, with no percentage and no
ceiling: the plan limit belongs to the hosting account and this code has not
verified it.

## Verifying a door

A door is not done until these are shown, not assumed:

1. With the environment unset, the path 404s like any other unknown path.
2. A normal user token buys nothing: the door never reads it, and a request carrying
   one is answered exactly as a stranger's request is.
3. The passphrase alone creates no session; the ticket alone creates none.
4. A TOTP code works once and is refused the second time inside its window.
5. Five wrong passphrases lock the door, and the lock survives a restart.
6. A recovery code works once and shows how many are left.
7. The session cookie is `HttpOnly`, `SameSite=Strict`, path-scoped, and the
   session row disappears when revoked.
8. Signing out everywhere ends every session on the next request.
9. The page names no product and loads nothing from another origin.
10. No route returns a person's data.

## What is project-specific

Everything else is the same everywhere.

| Project-specific | Why |
| --- | --- |
| The mount path and `ADMIN_SECRET` | one random segment and one secret per project |
| The storage adapter: two collections on Mongo, two tables on Postgres, two KV namespaces on Workers | the door owns its own storage and never touches the product's tables |
| What the panels read, through a read-only role or views | the minimum data each panel needs, decided per project |
| The seeding command, which is the same script against that project's database | |

The reusable part is `src/admin/core/`: TOTP, sealing, recovery codes and the
lockout ladder, with no knowledge of a database or a framework. A project on
another stack copies that folder and writes its own adapter around it.

## Adding this to another project

Not yet. Each project gets told what it needs first, and nothing on another
project changes without Khalid's word. Greenify stores its data in Postgres, so
its adapter will not be a copy of Thabat's even though the core will be.

## Deliberately absent

No user list. No impersonation. No export. No admin notes. No "who is online". No
email in any view. No password reset for the admin identity. No second admin. No
API key. No way to turn the door off from inside itself.
