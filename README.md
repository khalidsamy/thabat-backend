# Thabat Quran Backend

## 1. Project Overview
Thabat is a specialized Quran memorization tracking and analytics platform designed to foster consistency and community engagement. This repository contains the RESTful Node.js backend architecture powering the Thabat application. It handles user authentication, continuous progress tracking, automated historical analytics, gamified achievements, and a global leaderboard engine. It is built to be resilient, performant, and secure for production deployment.

## 2. Features
- **User Authentication**: Secure registration and login flow utilizing bcrypt password hashing and JSON Web Tokens (JWT).
- **Progress Tracking**: Sophisticated daily logging mechanism that tracks total pages memorized, daily targets, and automated history ledgers.
- **Streak Engine**: Native continuous habit tracking that automatically validates daily submissions and stores historical maximum consecutive days (longest streak).
- **In-Depth Analytics**: Computes trailing 7-day activity metrics, completion rates, and historical charting data for frontend presentation.
- **Global Leaderboard**: An optimized ranking system calculating explicitly active users based on their longest standing streaks and pages memorized.
- **Achievement System**: Dynamic logic evaluating user thresholds and dispensing unlocked achievements seamlessly without inflating database footprint.

## 3. Tech Stack
- **Runtime Environment**: Node.js
- **Framework**: Express.js
- **Database**: MongoDB (managed via Mongoose ODM)
- **Security & Auth**: JSON Web Tokens (JWT), bcrypt, Helmet, Express Rate Limit

## 4. API Endpoints

### Authentication
- `POST /api/auth/register` - Create a new user account
- `POST /api/auth/login` - Authenticate an existing user and retrieve access tokens

### Progress (Protected)
- `GET /api/progress` - Fetch general progress objects
- `POST /api/progress/update` - Log daily progress and trigger automated streak mapping
- `GET /api/progress/today` - Retrieve metrics pertaining strictly to the current day
- `GET /api/progress/stats` - Retrieve overall life-time consistency analytics
- `GET /api/progress/weekly` - Fetch aggregated history spanning a 7-day retrospective window
- `GET /api/progress/chart` - Pull standard, backfilled visual axis data explicitly for charting libraries

### Community & Gamification
- `GET /api/leaderboard` - Fetch the top globally active memorizers (Public)
- `GET /api/achievements` - Dynamically compute progress accomplishments (Protected)

### AI Assistant (Protected)
- `POST /api/ai/chat` - Ask the coach a question; the first turn opens a conversation and later turns continue it when `conversationId` is sent. The account snapshot travels in an optional `context` field, never inside `message`, so the stored question is exactly what the user asked
- `GET /api/ai/chat/conversations` - List the signed-in user's conversations, newest first (summaries only, never message bodies)
- `GET /api/ai/chat/conversations/:id` - Open one conversation with its turns
- `DELETE /api/ai/chat/conversations/:id` - Delete one of the caller's conversations
- `POST /api/ai/transcribe` - Transcribe a recording (multipart `audio`)
- `POST /api/ai/recite` - Check a recitation against the page (multipart `audio`, `surah`, `ayahFrom`, `ayahTo`)

Every conversation query carries the signed-in user's id, so one account can never list, open or delete another's, even with a guessed id. A conversation keeps its newest 200 turns. A question stored by an older build still carries an appended `(سياق من حسابي: ...)` block; the read path strips it, so titles, previews and reopened conversations show the question alone.

The output guard (`src/utils/outputGuard.js`) refuses scripture, hadith, attributions and rulings on whatever the model returns. Surah names are exempt from its mushaf-mark rule: the app stores the current surah with its mushaf marks (`سُورَةُ العَصۡرِ`), and a plan answer that names it must not be mistaken for a quotation.

### Suggestion box (public)

- `GET /suggestions` - The box itself, in Arabic, as a complete page
- `POST /suggestions` - The page's own form (`body`)
- `POST /api/suggestions` - The same submission as JSON, for the site's own form; `Authorization: Bearer <token>` attributes it to the account, and no token means it arrives anonymously

A suggestion is stored whether or not the filter flagged it: clean text goes to the inbox, flagged text goes to the same inbox at the top with the rule that caught it. Nothing is dropped for what the filter thinks, and the visitor's answer is identical either way, so the filter cannot be searched from outside. 600 characters, four an hour per client address, six an hour per account. The inbox is `/suggestions` inside the admin door, with read, archive and restore, and no route that edits the text. The full shape, what the filter catches and what it cannot, is in [docs/suggestions.md](docs/suggestions.md).

### Login rate limit

Two limiters, both answering in Arabic with a 429:

`POST /api/auth/login` and `POST /api/auth/register` are guarded by `src/middleware/authRateLimit.js`: ten failed attempts per fifteen minutes, keyed on the client address (first `X-Forwarded-For` entry, set by Cloudflare) together with the email being tried. Successful sign-ins do not spend the budget, so a working login is never pushed out. A wrong password still returns the same `401 {"success":false,"message":"Invalid credentials"}`; only the attempt past the limit gets `429` with `{"success":false,"message":"Too many attempts. Try again in 15 minutes."}`.

## 5. Setup Instructions

### Prerequisites
- Node.js (v18 or higher recommended)
- A running MongoDB cluster (e.g., MongoDB Atlas) or local instance

### Installation
1. Clone the repository.
2. Initialize the terminal within the root directory (`thabat-backend`).
3. Execute `npm install` to load all necessary dependencies.
4. Duplicate the attached `.env.example` file and explicitly rename the copy to `.env`.
5. Execute `npm run dev` for local hot-reloading (via nodemon), or `npm start` for production execution.

## 6. Environment Variables
To securely operate the API, the following variables must be populated inside your `.env` file prior to booting the server:

- `MONGO_URI`: The isolated connection string binding the application to MongoDB.
- `JWT_SECRET`: The cryptographic alphanumeric key used to securely sign and verify authentication tokens.
- `PORT`: Declares the localized network interface port (Execution falls back to 3001 if omitted).
- `CLIENT_URL`: Dictates strict CORS permission rules matching your frontend domain.
- `NODE_ENV`: Define the operative environment state (Setting exactly to `production` boots custom request logging).

## 7. Future Improvements
- Establish role-based access control (RBAC) structure enabling moderation dashboards.
- Refactor token execution incorporating a standard Refresh Token system for indefinite safe persistence.
- Layer the backend with comprehensive integration and component tests utilizing Jest/Supertest.
- Build isolated group models enabling private leaderboard brackets entirely separate from the global rankings.

## 10 Dec 2026 - old history rows lose the account snapshot

Titles saved before the snapshot moved out of the question were cut off at 60 characters, so
they carry the snapshot with the closing bracket missing. `stripContext` now drops the block to
the end of the text whether or not that bracket is there, so those rows read as the question
alone.

## 12 Dec 2026 - the ladder block never appeared

`getDue` and `recordResult` read the owner as `req.user._id`, but the token carries `userId`
(the middleware sets `req.user` to the decoded token). The query matched nothing, so the
consolidation block stayed empty for every account even though the rows were being written.
Both now go through one `ownerId(req)` accessor, with a test. Verified live: the block listed
pages 11 and 12 at rung 1, recording a score moved page 12 to rung 1 with its next check on
13 Dec, and the block dropped it.

## 12 Dec 2026 - the assistant reads the user's real plan

Setup has always asked which way the user is memorising, and `PATCH /user/profile` silently
dropped it, so the assistant only ever saw the schema default and told an end-first user to start
at Al-Baqarah page 1. `hifzDirection` is now stored, and the assistant's context is built by
`src/utils/userContext.js`, which states the path, the first surah of that path (الناس then الفلق
for من النهاية, البقرة for من البداية), the next page in that direction, and the real progress.
The default target surah is no longer sent as if the user had chosen it, and an unrecorded path
is reported as unrecorded rather than guessed.

## 12 Dec 2026 - the assistant sees the ladder and the last two weeks

The context builder now also reads what is due for consolidation today (from the ladder), the
last recitation with its score and date (from masteryHistory), and the last fourteen days of
logged history: how many days were logged, the page total, how long since the last entry, and the
surahs listened to. The instruction tells the assistant to lead with those when asked to organise
a day, describe progress, or choose what to review first.

Also in this pass: the dead script `src/tmp/test_errors.js` is gone. It was a one-off probe left in
the source tree; nothing imported it.

## 15 Dec 2026 - the suggestion box

A public box at `/suggestions` and an inbox for it in the door. The filter is a denylist that
undoes the usual spelling games before it looks, and it never decides that a suggestion is thrown
away: a flagged one is stored, marked `held`, and put at the top of the inbox with the rule that
caught it. Both kinds get the same answer back, so nobody can search the filter from outside.

`Suggestion.user` names the account the way every other collection here does, which is what makes
`src/services/accountDeletion.js` clear a deleted account's suggestions; the ones sent with no
account are nobody's and stay. `test/accountDeletion.test.js` caught that omission before the
branch was finished, which is the test doing its job.
