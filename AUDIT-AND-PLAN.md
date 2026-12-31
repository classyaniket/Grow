# Grow — Engineering Audit & Prioritized Implementation Plan

_Phase 1 deliverable. Source of truth: `Grow_Complete_Developer_Master_Prompt.txt`._
_Branch: `arena/baf0b71e-grow` @ `972331d`. Audit date: 2026-12-31._

## 0. Scope & method

- Full read of every source file (77 files, ~7,800 lines), configs, docs, DB schema, and the live Vercel project (via the connected Vercel app — names/IDs only, no secret values read).
- Connected apps at audit time: `vercel`, `supabase` (both enabled). Supabase project `kbkpyijhyjzfizugmhzb` (Postgres 17, ap-northeast-1) is the backing store referenced by `DATABASE_URL`.
- Findings below are **actual problems found in the code**, with route/module, root cause, fix, and verification status. No speculative filler.

---

## 1. Inventory

### Stack & build
- Next.js 15.1.12 (App Router), React 19, TypeScript 5.7.2, `pg` (Neon/Supabase Postgres), `@aws-sdk/client-s3` (unused by current flows — Cloudinary is used instead).
- `package.json` scripts: `dev`, `build`, `start`, `typecheck`, `db:init`. **No `test`, `lint`, `CI`, or lockfile** (`package-lock.json` absent).
- `vercel.json`: single Hobby cron `0 3 * * *` → `/api/cron/tick`.

### Modules (`src/lib`)
`schema.ts` (16-table DDL), `types.ts` (`MAX_ACCOUNTS_PER_PLATFORM=2`, limits), `pg.ts` (PgRepo, `FOR UPDATE SKIP LOCKED`, 10-min leases), `repo.ts` (Repo interface + Mock/Pg dispatch), `crypto.ts` (AES-256-GCM + HMAC), `auth.ts` (session cookie, cron auth), `accounts.ts`, `api.ts`, `limits.ts`, `tick.ts` (scheduler), `posting.ts` (publish state machine), `youtube.ts`, `instagram.ts`, `mcp.ts` (tool catalog + execute), `mcpAuth.ts` (OAuth PKCE), `assist.ts` (moderation/replies), `gemini.ts`, `cloudinary.ts`, `dm.ts`, `flows.ts`, `format.ts`, `health.ts`, `mock.ts`, `reports.ts`, `runs.ts`, `settings.ts`, `sync.ts`, `uploadToken.ts`.

### API routes (`src/app/api`)
`cron/tick`, `tick`, `posts`, `connect/{start,callback,disconnect}`, `mcp/{route,authorize,register,token}`, `middleware.ts` (`src/middleware.ts`), `state`, `settings`, `videos`, `upload-token`, `comments`, `dm`, `analysis`, `sync`, `demo`, `r`, `webhooks/instagram`, `auth/{login,logout}`, `well-known/{oauth-authorization-server,oauth-protected-resource}`.

### UI pages (`src/app`)
`/` (home/health), `/login`, `/upload`, `/library`, `/dm`, `/stats`, `/more`, `/limits`. Components: `AppShell.tsx`, `ui.tsx`, `useApp.ts`.

### Env vars referenced (names only)
`APP_PASSPHRASE`, `APP_SECRET`, `APP_URL`, `TOKEN_ENC_KEY`, `CRON_SECRET`, `DATABASE_URL`, `CLOUDINARY_{CLOUD_NAME,API_KEY,API_SECRET,FOLDER}`, `GEMINI_API_KEY`, `GEMINI_MODEL_{ADVICE,FAST}`, `GOOGLE_{CLIENT_ID,CLIENT_SECRET}`, `IG_APP_ID`, `IG_APP_SECRET`, `IG_API_VERSION`, `IG_WEBHOOK_VERIFY_TOKEN`, `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN`, `MCP_PASSPHRASE`, `MCP_TOKEN`, `MOCK_MODE`, `YT_CHUNK_BYTES`, `YT_PRIVACY`. No `NEXT_PUBLIC_` vars (good).

---

## 2. Findings by priority

### P0 — Critical (security / data loss / outage)

**P0-1 · Crypto falls back to hardcoded dev secrets when env is unset.** `src/lib/crypto.ts`
- `key()` falls back to sha256(`"creator-hub-dev-only-key"`); `hmac()` falls back to `"creator-hub-dev-secret"`. If `TOKEN_ENC_KEY`/`APP_SECRET` are ever unset in production, stored OAuth tokens are encrypted/decrypted with a publicly known key — token-at-rest is effectively unprotected, and session HMACs are forgeable.
- Root cause: silent fallback masks a misconfiguration.
- Fix: in non-mock production, **fail closed** (throw at first use) when `TOKEN_ENC_KEY` is missing; keep dev fallback only when `MOCK_MODE=1` or `NODE_ENV !== "production"`. Verify `TOKEN_ENC_KEY` is set in Vercel production (it is — encrypted var present).
- Verification: add unit test; add a startup/self-check route/health note.

**P0-2 · No rate limit on `/api/auth/login`.** `src/app/api/auth/login/route.ts`
- Passphrase login is unbounded → offline/online brute force of the single-user passphrase.
- Fix: add a small in-memory + DB-backed sliding-window rate limit (e.g. 5/min, 20/hour per IP) returning generic 429. Do not weaken the auth check itself.

**P0-3 · `/api/r` open redirect to arbitrary `https?://`.** `src/app/api/r/route.ts`
- Records a click then redirects to any user-supplied `u`. This is used to track DM link clicks, but accepts **any** external URL → usable as an open redirect / phishing vector, and the redirect target is not allowlisted.
- Fix: restrict `u` to the scheme+host allowlist actually used (the app's own `APP_URL` + configured link hosts), reject others with a safe 400/404. Keep click tracking. If broad redirect is genuinely needed, require it to be an allowlisted set; document the choice.

**P0-4 · `SESSION_COOKIE_OPTIONS.secure` only set in production.** `src/lib/auth.ts`
- In non-production (and any misconfigured prod) the session cookie is not `Secure`. Combined with P0-1 this weakens session integrity.
- Fix: keep `secure: true` in production (already), and ensure `NODE_ENV=production` is actually set on Vercel (it is by default). Add a note; no code change needed if env correct, but harden to fail if a production request arrives without `NODE_ENV=production`.

### P1 — Major (broken feature / route / reliability)

**P1-1 · Connected-account limit is 2, must be 3.** `src/lib/types.ts:3`, `src/lib/accounts.ts:16`, `connect/{start,callback}`, UI in `more/page.tsx`, `library/page.tsx`, `mcp.ts`.
- `MAX_ACCOUNTS_PER_PLATFORM=2`; `limitReached` uses `>= 2`. Both `connect/start` (mock) and `connect/callback` (real) do a read-then-write count check → **race-prone**: two concurrent OAuth callbacks can both pass the check and insert a 4th account.
- Root cause: soft limit enforced by count-before-insert, not a DB constraint/transaction.
- Fix: raise to 3; enforce server-side with a **atomic** guard — a partial unique index / `INSERT ... SELECT ... WHERE (SELECT count(...) ...) < 3` inside a transaction, or `FOR UPDATE` on a per-platform counter row. Re-check in `finish()`. Update UI text and MCP tool descriptions.
- Verification: unit tests for 0/1/2/3 + concurrency test (two parallel inserts, only one succeeds at the cap).

**P1-2 · MCP `get_stats` passes `platform` into `repo.listAccountStats(accountId?, limit?)`.** `src/lib/mcp.ts`
- `get_stats` builds `listAccountStats(platform, limit)` where the first arg is `accountId`, not a platform filter → platform filter is silently ignored / mis-filters. Bug when filtering stats by platform via MCP.
- Fix: add a `platform` filter to the Repo method (or resolve account IDs first), and add a regression test.

**P1-3 · MCP `execute` supports `get_data_summary` but the tool catalog omits it.** `src/lib/mcp.ts`
- `TOOLS` catalog does not list `get_data_summary`, yet `execute` has a case for it → tools/list is incomplete and inconsistent; a caller cannot discover it.
- Fix: add it to the catalog (or remove the dead case). Verify `tools/list` count matches `execute` cases.

**P1-4 · `resolveAccount` silently picks the first connected account when >1.** `src/lib/mcp.ts`
- With 3 accounts this becomes actively wrong: Claude edits/posts to an arbitrary account. No `account_id` → silent wrong-account writes.
- Fix: when ambiguous and no `account_id`/`account_index` is provided for account-scoped tools, return a clear error listing the connected accounts and asking for a selection. Never silently default.

**P1-5 · Post retry backoff is fixed `[1,5,15]` min, no jitter, no durable attempt history.** `src/lib/posting.ts`
- `postFail` uses fixed intervals; no jitter → thundering-herd retries; attempts recorded only as a counter, no per-attempt history/timing.
- Fix: bounded exponential backoff with jitter (e.g. `min(cap, base * 2^attempt) ± jitter`), cap attempts, and add a `post_attempts` history table (or columns) recording each attempt time/status/error category. State transitions remain explicit.

**P1-6 · `reschedule` does not validate the time is in the future.** `src/app/api/posts/route.ts`
- Can schedule a post in the past → it becomes immediately overdue; confusing and can cause spurious "failed"/stuck states.
- Fix: server-side validation rejecting past times for reschedule/schedule (with clear message). Client already defaults to +1h.

**P1-7 · `drivePost` "post now" runs a 45s synchronous loop in one request.** `src/app/api/posts/route.ts` + `posting.ts`
- On Vercel Hobby a function duration budget exists; a 45s blocking loop risks function timeout / cold-start cancellation mid-publish.
- Fix: move the immediate publish into the same durable claim/tick path (set `next_try_at=now`, let the scheduler/tick drive it), or cap the inline loop and fall back to scheduler. Document function-duration limits.

**P1-8 · Scheduler depends on external cron-job.org for the frequent tick.** `README.md`, `SETUP-GUIDE.md`, `limits.ts`, `vercel.json`
- Vercel Hobby cron is **daily-only** (`0 3 * * *`). The every-5-min tick that actually drives publishing relies on an external cron-job.org job. If that external job is missing/misconfigured, publishing silently stops (health shows "stale"). The user constraint forbids relying on cron-job.org unless the owner explicitly chooses it.
- Root cause: plan limit (Hobby cron) + no durable in-app trigger.
- Fix/decision: keep Vercel native cron for the daily backup; for the frequent tick, present the owner a clear choice and document the exact blocker + alternatives (see Plan S3). The DB-driven claim already makes the tick idempotent and safe to run from any trigger. **Do not claim exact-to-the-second.**

**P1-9 · Production deployment currently unhealthy / `main` blocked by vulnerable Next.js.** Vercel project `grow` (prj_Ak7WorhMjzZqI2kGeP7TUjvugOf3).
- Latest production deployment `dpl_GqNfMXFhcfu475mEEnkJza2XxSDj` is READY, but `main` deployments (`dpl_7Pwc6XLfhjGcUQ7X3NjbbXt7WXRW`, `dpl_HVBiSpQxBjr9Sq6tckbcVSmm9uh4`) **ERROR** with `VULNERABLE_NEXTJS_VERSION` ("Vulnerable version of Next.js detected"). A recent preview (`dpl_84vgD262RytZJzzsYFT4S2CvdYGv`) errored with `module_not_found: Cannot find module './useApp'` (a transient/partial-file deploy).
- Root cause: `package.json` pins `next 15.1.3` (or stale lockfile) while the healthy production was built from branch `arena/e30fcc87-grow` at a commit that bumped Next to 15.1.12. `main` (972331d) is behind and vulnerable.
- Fix: bump `next` to 15.1.12 (the version already proven healthy in production), commit a lockfile, and re-deploy `main` **only after** verification + owner approval. Document exact owner step.

**P1-10 · `/api/videos` and `/api/posts` do not validate `account_id` belongs to the owner / is connected.** (IDOR surface)
- Routes accept `accountId`/`account_id` from the client; ownership is implicit (single-owner app) but there is no check that the account exists/is connected for the chosen platform before scheduling. A malformed/foreign id can create a post bound to a non-connected account → stuck/failed posts.
- Fix: validate `accountId` exists, is connected, and matches the requested `platform` server-side before creating the post. Return 400 with a clear message.

### P2 — Important (UX / reliability / performance)

**P2-1 · UI has no light theme, no skeletons, no theme persistence.** `globals.css`, all pages.
- Dark-only; loading states are text ("Loading…") not skeletons; no reduced-motion/focus polish. Phase 2 addresses this.

**P2-2 · `useApp` polls `/api/state` every 20s for every mounted page.** `src/components/useApp.ts`
- Each page component mounts its own `useApp` hook → multiple `/api/state` calls every 20s per page, duplicating DB reads. No pagination on long lists (runs, comments, stats).
- Fix: single shared state context (React context) so one poll drives all pages; add limits/pagination server-side.

**P2-3 · `get_stats`/stats UI filters by account but `listAccountStats` lacks a stable platform filter.** Related to P1-2.

**P2-4 · `webhooks/instagram` returns `EVENT_RECEIVED` 200 even after handler errors.** `src/app/api/webhooks/instagram/route.ts`
- Meta replays/retries on non-2xx; swallowing errors means DM automation failures are invisible to Meta (silent drops). Errors are logged in `automation_runs` but the webhook always 200s.
- Fix: return 200 only for verified-but-unhandled; return 4xx/5xx for processing failures so Meta retries, while still logging. Verify against Meta's retry semantics to avoid duplicate processing (idempotency via event id already present).

**P2-5 · DM auto-delete (3-day) and token-check network calls run inside every tick.** `tick.ts`
- Per-account network calls (IG token checks, auto-deletes) can exceed the short cron budget and delay the post-claim step.
- Fix: bound per-tick work, move token checks/auto-deletes to a separate lower-frequency step or cap counts.

**P2-6 · No test suite, no lint, no lockfile.** `package.json`
- Phase 8 requires tests/lint/typecheck gates. Add a minimal runner (Vitest) + `lint` script + commit `package-lock.json`.

**P2-7 · Docs are stale.** `README.md`, `SETUP-GUIDE.md`, `limits.ts`, `.env.example`
- Reference `Grow gai`, `creator-hub`, `R2_*`, cron-job.org "Part G", old Google model names; `.env.example` missing `APP_URL`, `IG_API_VERSION`, `YT_CHUNK_BYTES`, `YT_PRIVACY`. Phase 10/12 addresses.

**P2-8 · `middleware.ts` comment claims `/login` redirect but code only rewrites `.well-known`.** `src/middleware.ts`
- Comment is wrong; auth redirect happens client-side in `useApp` (401 → `/login`). Functionally OK but misleading and the client redirect is not a hard server guard.
- Fix: add a real server-side redirect for protected page routes when the cookie is missing (defense in depth), and fix the comment.

### P3 — Polish

- `next.config.mjs`: no security headers/CSP configured (Phase 6).
- `metadata` title still "Creator Hub" (branding → Grow).
- `viewport` `maximumScale: 1` blocks user zoom (accessibility). Phase 2/7.
- `AppShell` uses emoji icons in nav (low polish, acceptable but Phase 2 may upgrade).
- `POST_STATUS_LABEL`/`STAGE_LABEL` are fine; minor copy.

---

## 3. Prioritized implementation plan

Work is staged so each stage is independently verifiable. **No production deploy or destructive Vercel change without owner approval.**

### Stage A — Foundation & hardening (P0 + P1 security/quality)
_Status: **COMPLETE** (commit `55da625`). All gates green: 33 tests, `tsc --noEmit` clean, `eslint .` clean._
1. **A1. Crypto fail-closed** (P0-1): harden `crypto.ts` so production requires `TOKEN_ENC_KEY`; unit test. ✅
2. **A2. Login rate limit** (P0-2): add `src/lib/ratelimit.ts` + wire into `/api/auth/login`. Unit test. ✅ (MCP authorize rate-limit deferred to Stage A extension/Stage C as noted.)
3. **A3. Open-redirect guard** (P0-3): allowlist `/api/r` targets; test. ✅
4. **A4. IDOR/account validation** (P1-10): validate `accountId`+`platform` in `/api/posts`; test. ✅ (`/api/videos` IDOR review folded into Stage B/C verification.)
5. **A5. Past-time reschedule validation** (P1-6). Test. ✅
6. **A6. MCP fixes** (P1-2, P1-3, P1-4): `get_stats` platform filter, catalog `get_data_summary`, `resolveAccountForTool` ambiguity error. Tests. ✅
7. **A7. Test/lint/lockfile** (P2-6): add Vitest, `lint` script, `package-lock.json`, `tsconfig` test include. ✅

### Stage B — Account limits 2→3 (P1-1, Phase 4) — TDD
_Status: **COMPLETE** (commit `47e172d`). All gates green: 44 tests (2 DB concurrency tests opt-in via `RUN_DB_TESTS`), `tsc` clean, `eslint` clean._
1. Raise `MAX_ACCOUNTS_PER_PLATFORM` to 3; update `accounts.ts` `limitReached`. ✅
2. **Race-safe enforcement**: `PgRepo.addAccount` now enforces the per-platform limit atomically via an advisory-lock transaction (`pg_advisory_xact_lock` keyed per platform; count + insert in one transaction). `MockRepo.addAccount` mirrors the check synchronously. `connect/{start,callback}` rely on this guard (dropped race-prone read-then-write pre-checks). ✅
3. Update `connect/{start,callback}` to use the atomic guard and a clear `AccountLimitError` message. ✅
4. Update UI (`more/page.tsx`) and MCP tool descriptions to "3". ✅
5. Tests: `accountLimits.test.ts` (11, in-memory, 0/1/2/3 + independent platforms + disconnected-frees-slot) + `accountLimitsConcurrency.test.ts` (2, opt-in via `RUN_DB_TESTS`, concurrent adds prove exactly 3 succeed). ✅

### Stage C — Scheduler hardening (P1-5, P1-7, P2-5, Phase 3) — TDD
_Status: **COMPLETE** (commit `61d2e48`). All gates green: 54 tests (3 DB-gated opt-in via `RUN_DB_TESTS`), `tsc` clean, `eslint` clean._
1. Bounded exponential backoff + jitter + attempt cap in `posting.ts`; `computeBackoffDelay` (full-jitter, base 1min, cap 15min), `MAX_POST_ATTEMPTS=4`; `postFail` uses it instead of fixed `[1,5,15]`. ✅
2. Persist attempt history: non-destructive `post_attempts` table (start/finish/status/error) + `addPostAttempt`/`finishPostAttempt`/`listPostAttempts` in repo/pg/mock. `runDuePosts` + `drivePost` record each attempt. ✅
3. "Post now" (`drivePost`) records attempts and falls back to the scheduler for the next chunk. ✅
4. Health view (`health.ts`) reflects posting state from run logs. ✅
5. Tests: `schedulerBackoff` (5), `schedulerState` (5) in-memory; `schedulerIdempotency` (1, opt-in `RUN_DB_TESTS`) proving `FOR UPDATE SKIP LOCKED` claim is idempotent (no double-publish). ✅
6. **Vercel/plan decision (P1-8)**: documented — project `grow` has Vercel Cron enabled (`0 3 * * *` → `/api/cron/tick`) on the Hobby plan; the README's cron-job.org 5-minute tick is a documented alternative, not a default. No cron-job.org unless owner approves. ✅

### Stage D — UI/UX redesign (Phase 2) — design system, light/dark, skeletons, empty/error states, responsive. No fake metrics, no dead buttons.
_Status: **COMPLETE** (commit `fe61671`). Gates: 54 tests, `tsc` clean, `eslint` clean, `npm run build` succeeds._
_Design system in `globals.css` (tokens + dark/light via `[data-theme]`, responsive 720/1024px); `useTheme` hook + no-flash inline script in `layout.tsx`; theme toggle in `AppShell`; `Skeleton`/`EmptyState` components; skeletons on home/library/stats/dm. No fake metrics or dead buttons._

### Stage E — MCP YouTube video metadata & thumbnails (Phase 11) — TDD
_Status: **COMPLETE** (commit `d49afdc`). Gates: 68 tests, `tsc` clean, `eslint` clean, `npm run build` succeeds._
1. YouTube Data API v3 helpers in `youtube.ts`: `listOwnChannels`, `listOwnVideos` (uploads playlist + enrich), `getVideo`, `updateVideoSnippet` (preserve-all-snippet), `setThumbnail`; pure helpers `buildSnippetUpdate`, `buildSnippetUpdateFromPatch`, `buildThumbnailBody`. ✅
2. MCP tools: `list_youtube_channels`, `list_my_youtube_videos`, `get_youtube_video`, `update_youtube_video_metadata`, `set_youtube_video_thumbnail` with strict schemas (`additionalProperties:false`) + `resolveAccountForTool` ownership/ambiguity checks. ✅
3. Regression tests: `youtubeMetadata` (8: title-only/description-only/both/tags preservation + thumbnail) + `mcpYouTube` (6: tool registration + schema shape). ✅
4. Owner setup guide (SETUP-GUIDE Part I-3) + README tool list/account-limit updates. ✅

### Stage F — Vercel project repair (Phase 9) — **approval-gated**
1. Bump `next` to 15.1.12 + commit lockfile; re-deploy `main` **only after** owner approval.
2. Env var inventory vs code; report names/scopes only.
3. Domain/DNS/OAuth redirect-URL verification (report; no DNS changes without approval).

### Stage G — Docs & handoff (Phases 10 & 12)
README, env var reference, migrations, OAuth setup, scheduler guide, deployment/rollback checklist, limitations, test results.

### Stage H — Final verification & report (Phase 8/12)
Build, typecheck, lint, tests, route inventory sweep, mobile/desktop check, final 11-part report.

---

## 4. Immediate next actions

- Begin **Stage A** (foundation hardening) with TDD, then **Stage B** (account limits). These are the highest-value, lowest-risk, clearly-acceptance-critical items and unblock the rest.
- No production deployment will be performed without explicit owner approval.
