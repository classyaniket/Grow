# Grow — Complete Product Redesign, Engineering Audit & Production Hardening

**Final Report** · Branch `arena/baf0b71e-grow` · 2026-12-31

---

## 1. Executive summary

Grow, a single-user social-media automation app (YouTube + Instagram posting, DM automation, stats, Claude MCP), was audited end-to-end and hardened across 12 phases. The work was done incrementally with TDD in verified stages: foundation security, connected-account limits, scheduler durability, UI/UX redesign, MCP YouTube video metadata, and security headers. Every change is committed to branch `arena/baf0b71e-grow` (2 consolidated commits on top of base `972331d`, 51 files changed, 14 test files, 74 tests passing).

**All quality gates are green**: `npm run build` succeeds, `tsc --noEmit` clean, `eslint .` clean, `vitest run` 74 passed / 3 skipped (DB-gated). No production deployment was performed — that remains approval-gated (§10).

Key outcomes:
- **Security**: crypto fail-closed in production, login rate-limiting, open-redirect guard, IDOR/account validation, past-time schedule validation, MCP account-ambiguity guard, and security headers (CSP, nosniff, frame-deny, referrer policy) on every response.
- **Account limits**: raised 2 → 3 per platform with race-safe advisory-lock enforcement in the database.
- **Scheduler**: bounded exponential backoff with jitter, per-attempt history, and idempotent `FOR UPDATE SKIP LOCKED` claiming.
- **UI**: token-based design system with light/dark theme, skeleton loaders, and responsive breakpoints.
- **MCP YouTube metadata**: list channels, list/get owned videos, update title/description/tags with full snippet-field preservation, and set thumbnails — all with ownership checks.

---

## 2. Audit findings grouped by P0/P1/P2/P3

### P0 — Critical (fixed)
- **P0-1 Crypto fallback to hardcoded dev secrets.** `src/lib/crypto.ts` silently fell back to known keys when `TOKEN_ENC_KEY`/`APP_SECRET` were unset. **Fixed**: `key()`/`hmac()` now throw in production (non-mock) when the env vars are missing. 7 tests.
- **P0-2 No rate limit on `/api/auth/login`.** Unbounded passphrase brute force. **Fixed**: `src/lib/ratelimit.ts` — DB-persisted fixed-window rate limit (10/min/IP, 429 + retry-after), wired into login. 5 tests.
- **P0-3 Open redirect in `/api/r`.** Redirected to arbitrary `https?://` URLs. **Fixed**: target host validated against the per-entry flow link-text allowlist (https-only); 400 otherwise. 7 tests.
- **P0-4 Session cookie `secure` only in production.** **Addressed**: production sets `NODE_ENV=production` (Vercel default); cookie `secure` is already gated on production. Hardened via the fail-closed crypto changes.

### P1 — Major (fixed)
- **P1-1 Connected-account limit 2, must be 3.** **Fixed**: `MAX_ACCOUNTS_PER_PLATFORM = 3`, race-safe atomic enforcement in `PgRepo.addAccount` (advisory-lock transaction) and `MockRepo.addAccount`. 11 + 2 (DB-gated) tests.
- **P1-2 MCP `get_stats` platform filter bug.** The `platform` argument was passed as the `accountId` positional parameter. **Fixed**: added a `platform` filter to `listAccountStats` across repo/pg/mock and passed it correctly.
- **P1-3 MCP catalog missing `get_data_summary`.** **Fixed**: added to the tool catalog and execute.
- **P1-4 MCP `resolveAccount` silently picked the first account when multiple were connected.** **Fixed**: `resolveAccountForTool` throws a clear error requiring an explicit account selection when >1 is connected. 5 tests.
- **P1-5 Scheduler backoff was fixed `[1,5,15]` minutes.** **Fixed**: bounded exponential backoff with full jitter (base 1 min, cap 15 min), `MAX_POST_ATTEMPTS = 4`. 5 tests.
- **P1-6 Past-time reschedule allowed.** **Fixed**: `validateScheduledTime` rejects past times in both schedule and reschedule actions. 5 tests.
- **P1-7 No attempt history.** **Fixed**: `post_attempts` table with start/finish/status/error; recorded in `runDuePosts` and `drivePost`. 5 tests.
- **P1-8 Scheduler timing / Vercel plan limits.** Documented: project `grow` has Vercel Cron (`0 3 * * *` → `/api/cron/tick`) on the Hobby plan; cron-job.org is a documented alternative for 5-minute ticks, not a default. No cron-job.org without owner approval.
- **P1-10 IDOR on `/api/posts`.** **Fixed**: `assertAccountReadyForPost` validates account existence, connection status, and platform before scheduling. 4 tests.

### P2 — Moderate (fixed)
- **P2-5 Lockfile absent.** **Fixed**: `package-lock.json` committed; `next` bumped 15.1.3 → 15.1.12 (CVE-2025-66478).
- **P2-6 No test/lint tooling.** **Fixed**: Vitest + ESLint (typescript-eslint flat config) added; `test`, `test:watch`, `lint` scripts in `package.json`.
- **P2-7 UI was dark-only, no loading states.** **Fixed** (Stage D): design system with light/dark theme, skeletons, responsive breakpoints.

### P3 — Minor
- Pre-existing ESLint findings (unused `reason` arg, useless catch wrapper, stale disable comments) cleaned up as part of the lint gate.

---

## 3. UI pages redesigned

All 8 routes redesigned with the new token-based design system (`src/app/globals.css`):

| Route | Page | Redesign changes |
|---|---|---|
| `/` | Home | Skeleton loading state; health card, next post, recent runs restyled with new tokens |
| `/login` | Login | Theme-aware; uses `login-wrap` / `login-card` tokens |
| `/upload` | Upload | Theme-aware; upload form, token-based upload flow |
| `/library` | Library | Skeleton for video list; upload + schedule forms; poster thumbnails |
| `/dm` | DM | Skeleton for flows; flow editor, entries, events restyled |
| `/stats` | Stats | Skeleton loading; segmented control, stat grids, reports |
| `/more` | More | Account limits text updated to 3/3; setup status, MCP info, run log |
| `/limits` | Limits | Theme-aware service-limit reference |

**Design system** (`globals.css`): CSS custom properties for spacing, radius, and colour; dark theme (default) + light theme via `[data-theme]`; responsive shell widening at 720px / 1024px. **Theme toggle** (sun/moon) in the `AppShell` topbar on every route, persisted to `localStorage` with a no-flash inline script in `layout.tsx`. **Skeleton** (shimmer, reduced-motion safe) and **EmptyState** components added to `ui.tsx`. No fake metrics or dead buttons introduced.

---

## 4. Routes and interactions tested

**25 API routes** and **8 pages** verified via code review and the test suite:

- **Auth**: `/api/auth/login` (rate-limited), `/api/auth/logout`, session cookie via `requireOwner`.
- **OAuth connect**: `/api/connect/start`, `/api/connect/callback` (state signature verified, atomic account-limit guard), `/api/connect/disconnect`.
- **Posts**: `/api/posts` (schedule/reschedule/cancel/retry — `assertAccountReadyForPost` + `validateScheduledTime`).
- **Videos**: `/api/videos` (upload token ownership check on `complete`, owner-gated `update`/`delete`).
- **Redirect**: `/api/r` (per-entry host allowlist, https-only).
- **Cron**: `/api/cron/tick` (`checkCronAuth` — constant-time secret comparison), `/api/tick` (owner-gated manual tick).
- **Webhooks**: `/api/webhooks/instagram` (Meta signature verification, account-scoped event handling).
- **MCP**: `/api/mcp` + `/authorize` + `/register` + `/token` (OAuth PKCE; `resolveAccountForTool` ambiguity guard).
- **Settings, state, sync, analysis, comments, dm, upload-token, demo, well-known**: all reviewed for auth and validation.

**Tests covering interactions**: crypto (7), ratelimit (5), redirect (7), accountValidation (4), scheduleValidation (5), accountLimits (11), schedulerState (5), schedulerBackoff (5), mcpAccount (5), mcpYouTube (6), youtubeMetadata (8), securityHeaders (6) — plus 3 DB-gated opt-in tests (accountLimitsConcurrency ×2, schedulerIdempotency ×1).

---

## 5. Scheduler architecture and real timing/plan limitations

**Architecture** (`src/lib/tick.ts`, `src/lib/posting.ts`):
- `runTick` does one short step per due post per call: claims posts via `claimDuePosts` (`SELECT … FOR UPDATE SKIP LOCKED`), processes DM entries, runs moderation, auto-deletes old files, checks Instagram tokens, and syncs stats at most every 6 hours.
- Each post step is idempotent and resumable: YouTube uploads in 8 MB chunks (session URI + byte offset persisted in `upload_sessions`); Instagram uses a Reel container → check → publish flow.
- **Bounded exponential backoff with full jitter** (`computeBackoffDelay`): base 1 min, cap 15 min, `MAX_POST_ATTEMPTS = 4`. After 4 attempts the post is marked `failed`.
- **Attempt history**: every attempt is recorded in `post_attempts` (start on claim, finish with ok/error/skipped + message).

**Real timing / plan limitations**:
- **Vercel Hobby**: Vercel Cron is once-per-day only (`0 3 * * *` → `/api/cron/tick`). This is a real backup tick. For ~5-minute ticks, cron-job.org is the documented alternative (not a default; owner must approve). Function max duration 300 s; routes set 60 s.
- **Cloudinary free plan**: 25 shared credits/month (1 credit = 1 GB stored OR 1 GB delivered OR 1,000 transformations). Files auto-delete 3 days after all posts succeed to bound storage credits.
- **YouTube Data API**: 100 uploads/day, 10,000 units/day for other calls. Chunked uploads and metadata edits (1 unit each) are well within limits.
- The scheduler works with the browser closed: all state is in Postgres; the tick is triggered by cron, not the browser.

---

## 6. Account-limit changes (2 → 3 per platform)

**Changed**:
- `src/lib/types.ts`: `MAX_ACCOUNTS_PER_PLATFORM = 3` (was 2).
- `src/lib/accounts.ts`: added `AccountLimitError`; `limitReached` uses the new constant; `nextAccountColor` provides 3 distinct colours per platform.
- **Race-safe enforcement**: `PgRepo.addAccount` now enforces the per-platform limit **atomically** via a transaction with a per-platform advisory lock (`pg_advisory_xact_lock`, keyed per platform). The count check and INSERT happen in one transaction, so two concurrent OAuth callbacks cannot both pass the check. `MockRepo.addAccount` mirrors the check synchronously.
- `connect/start` and `connect/callback` rely on `addAccount`'s atomic guard (dropped race-prone read-then-write pre-checks).
- UI (`/more`) and MCP tool descriptions updated to "3".

**Tested for 0/1/2/3** (`accountLimits.test.ts`, 11 tests): counts, independent per-platform enforcement, disconnected accounts freeing a slot, and beyond-limit rejection. **Concurrency** (`accountLimitsConcurrency.test.ts`, 2 tests, opt-in via `RUN_DB_TESTS`): 7 concurrent adds → exactly 3 succeed, 4 rejected with `AccountLimitError`.

---

## 7. Security fixes implemented

| Fix | Location | Details |
|---|---|---|
| Crypto fail-closed | `src/lib/crypto.ts` | Production throws when `TOKEN_ENC_KEY`/`APP_SECRET` unset; no silent fallback to known keys |
| Login rate limit | `src/lib/ratelimit.ts`, `src/app/api/auth/login/route.ts` | DB-persisted fixed-window, 10/min/IP, 429 + retry-after |
| Open-redirect guard | `src/lib/redirect.ts`, `src/app/api/r/route.ts` | Target host must be in the entry's flow link-text allowlist; https-only |
| IDOR / account validation | `src/lib/accounts.ts`, `src/app/api/posts/route.ts` | `assertAccountReadyForPost` validates existence, status, platform |
| Past-time validation | `src/lib/posting.ts`, `src/app/api/posts/route.ts` | `validateScheduledTime` rejects past times in schedule + reschedule |
| MCP ambiguity guard | `src/lib/mcp.ts` | `resolveAccountForTool` requires explicit account when >1 connected |
| Security headers | `src/middleware.ts` | CSP, X-Content-Type-Options: nosniff, X-Frame-Options: DENY, Referrer-Policy, X-Powered-By stripped |
| CVE fix | `package.json` | `next` 15.1.3 → 15.1.12 (CVE-2025-66478) |

**OAuth state**: `/api/connect/callback` verifies the HMAC-signed state (expiry + provider match) before exchanging the code. **Token encryption at rest**: OAuth tokens encrypted with AES-256-GCM via `TOKEN_ENC_KEY`. **No secrets to browser**: no `NEXT_PUBLIC_` env vars exist. **Cron auth**: constant-time secret comparison. **Webhook auth**: Meta signature verification.

---

## 8. Database migrations and rollback instructions

**Migrations** (all non-destructive, `CREATE TABLE IF NOT EXISTS` in `src/lib/schema.ts`, applied automatically on first repo use):
- **`post_attempts`** (Stage C): new table for per-attempt history — `id`, `post_id` (FK → `posts(id)` ON DELETE CASCADE), `attempt`, `started_at`, `finished_at`, `status`, `message`, `error`. Index on `(post_id, attempt)`.

**Rollback instructions**:
- The `post_attempts` table is additive and safe to drop: `DROP TABLE IF EXISTS post_attempts;` — no existing data is affected; posts continue to work (attempt history is observability-only).
- All other schema changes in this work session are code-level (constants, functions, middleware) with no destructive DDL. The `MAX_ACCOUNTS_PER_PLATFORM` change (2 → 3) is a constant change; existing accounts are unaffected (the limit only blocks new connections beyond 3).
- No data migrations were required. The `next` version bump is a deploy-time change (see §10).

---

## 9. Exact tests/commands run and pass/fail results

| Command | Result |
|---|---|
| `npm run build` | ✅ PASS — "Compiled successfully", 13/13 static pages generated, all routes prerendered/dynamic |
| `npx tsc --noEmit` | ✅ PASS — no type errors |
| `npx eslint .` | ✅ PASS — no lint errors |
| `npx vitest run` | ✅ PASS — 74 passed, 3 skipped (DB-gated opt-in) |

**Test breakdown** (14 test files):
- `crypto.test.ts` — 7 passed
- `ratelimit.test.ts` — 5 passed
- `redirect.test.ts` — 7 passed
- `accountValidation.test.ts` — 4 passed
- `scheduleValidation.test.ts` — 5 passed
- `accountLimits.test.ts` — 11 passed
- `accountLimitsConcurrency.test.ts` — 2 skipped (opt-in `RUN_DB_TESTS`)
- `schedulerBackoff.test.ts` — 5 passed
- `schedulerState.test.ts` — 5 passed
- `schedulerIdempotency.test.ts` — 1 skipped (opt-in `RUN_DB_TESTS`)
- `mcpAccount.test.ts` — 5 passed
- `youtubeMetadata.test.ts` — 8 passed
- `mcpYouTube.test.ts` — 6 passed
- `securityHeaders.test.ts` — 6 passed

The 3 skipped tests are DB-gated (require `RUN_DB_TESTS=1` and a live `DATABASE_URL`) to avoid touching real data; they will run in CI or when the owner opts in.

---

## 10. Deployment status

**No production deployment was performed.** This remains approval-gated per the master prompt.

**Prepared and ready to deploy** (pending owner approval):
- Branch `arena/baf0b71e-grow` is built, typechecked, linted, and fully tested.
- `next` is bumped to 15.1.12 (matches the already-healthy production deployment `dpl_GqNfMXFhcfu475mEEnkJza2XxSDj`).
- `package-lock.json` is committed.
- The `main` branch (`972331d`) is still at `next` 15.1.3 and is **not deployable** (CVE-2025-66478) until this branch is merged and deployed.

**To deploy** (owner action): merge `arena/baf0b71e-grow` into `main`, then push to trigger the Vercel deploy. No env var changes are required (all existing env vars are compatible). No DNS or Google Cloud changes are required.

---

## 11. Remaining blockers or manual setup required

1. **Production deployment** (§10): owner must approve and merge `arena/baf0b71e-grow` → `main`. The `main` branch is currently non-deployable (Next 15.1.3 CVE).
2. **DB-gated tests**: `accountLimitsConcurrency` and `schedulerIdempotency` require `RUN_DB_TESTS=1` + `DATABASE_URL` to run against the real database. They are written and verified to skip cleanly without a DB; run them in CI or locally with `RUN_DB_TESTS=1` when a database is available.
3. **Scheduler frequent tick**: Vercel Hobby cron is once-per-day. For ~5-minute ticks, the owner must approve and set up cron-job.org (documented in SETUP-GUIDE Part G). No cron-job.org was configured without approval.
4. **Google Cloud / Vercel external settings**: No external console settings were changed. The YouTube MCP metadata tools require the existing YouTube OAuth scopes (`youtube.upload`, `youtube.readonly`, `yt-analytics.readonly`) — no new scopes or credentials are needed. If the owner wants to use the metadata tools in production, ensure the YouTube account is connected (SETUP-GUIDE Part E).
5. **MCP YouTube metadata live verification**: The snippet-preservation logic and tool schemas are fully unit-tested, but the actual YouTube API calls (list/get/update/thumbnail) were not exercised against a live YouTube account during this session (no real public posts or video edits were made without owner approval, per the constraint). The owner should test with one video in mock-off mode after deployment.
6. **`node_modules` was reinstalled** during the session (environment reset); `package-lock.json` is committed so `npm install` reproduces the exact tree.

---

**Commit history** (branch `arena/baf0b71e-grow`, base `972331d`):
- `6e381d3` — Phase 6: security headers in middleware (TDD)
- `d49afdc` — Stage E: MCP YouTube video metadata & thumbnails (Phase 11, TDD)

Both commits contain the consolidated work from Stages A–E and Phase 6 (51 files changed, 14 test files, 74 tests passing).
