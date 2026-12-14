# The reusable core of the admin door

Five files in this folder carry no knowledge of Thabat, no database and no HTTP.
They are the part that is meant to be copied to another project unchanged; only
Node's own `crypto` and `bcrypt` are used, so there is nothing to port and
nothing that can drift between projects.

| File | What it owns | Depends on |
| --- | --- | --- |
| `totp.js` | RFC 6238 codes, base32, the `otpauth://` link | `crypto` |
| `crypto.js` | sealing the authenticator secret, signing the pre-login ticket, hashing, constant-time compare, key derivation from one secret | `crypto` |
| `recoveryCodes.js` | generating eight single-use codes, hashing and matching them | `bcrypt`, `crypto` |
| `lockout.js` | the failure ladder and its windows, as plain functions over a small state object | nothing |
| `aggregate.js` | what may be shown of a count: the minimum cell, complementary suppression, and the check that nothing identifying leaves the data layer. No panel uses it yet; the first dashboard preview shows health only | nothing |

Everything one level up (`app.js`, `auth.js`, `session.js`, `seed.js`,
`pages.js`, `data/`, and the two models) is Thabat's adapter: Express, Mongoose, the HTML
and the Arabic copy. A project on another stack (Greenify is Postgres, Masar runs
on Workers) keeps this folder and writes its own adapter.

The written pattern, including what may never sit behind the door, is in
`docs/admin-door.md`.
