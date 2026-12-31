# Creator Hub

Repository: https://github.com/classyaniket/Grow (branch `main`).
Clone: `git clone https://github.com/classyaniket/Grow.git`

A personal, single-user social media automation app for one creator. It runs on a phone browser (Android Chrome) and on free services only.

**What it does**

- Connects up to 6 accounts (3 YouTube and 3 Instagram, OAuth). Each account has its own tokens, name and colour.
- Uploads videos to a library (stored in Cloudinary, sent straight from the phone with a signed upload), then posts them to YouTube or Instagram now or at a set time, on the account(s) the owner picks. No in-app video player: the app never loads the video file for playback, only a poster picture.
- Deletes each video file from Cloudinary 3 days after its post succeeded on all its platforms (or the platforms it was meant for). Pending, retrying or failed posts keep the file. Per-post "keep the file" switch. The record, caption, stats and links stay in the database.
- Comment auto-reply: when a keyword comment sends the DM, the app also replies under that comment in the owner's voice (one short sentence). "Owner voice" setting: the owner pastes 5 to 10 real replies; Gemini writes in that voice. Default reply: "link dm me bheja hai, dm check karo". Failed replies show on the health card and in the DM event list with the reason.
- Comment moderation: Gemini flags spam and abuse; comments with the owner's banned words are hidden too. Every hide is logged with the reason and one can be undone. "Reply to old comments" action answers comments older than 7 days that have no reply yet, once per comment, in the owner's voice, with a daily cap (default 20).
- MCP upload loop for Claude: `request_upload_link` gives a short single-use link (`/upload?t=<token>`, 30 minutes). The owner uploads on the phone, then `check_upload` confirms arrival, then `post_to_platforms` posts. The server refuses to post a video that is not `ready`. A public video URL can also be fetched into the library (`add_video_from_url`, same 100 MB limit).
- Captions are written by Claude (or the owner) and sent as given. The Gemini caption/hashtag tool is optional and never overwrites owner text.
- Runs scheduled posts from a scheduler endpoint: chunked YouTube uploads, Instagram Reel container → check → publish, retries.
- Shows video and account stats, AI advice, stuck-video explanations, audience comment summaries and content ideas (Google Gemini).
- Comment-to-DM automation: triggers (any post / next post / one post / Story reply / DM keyword), case-insensitive keywords, follow gate with a **real** Instagram API follow check, code-word fallback, one follow-up inside the 24 hour window, flow view with counts.
- Health check that answers three plain questions from stored logs and heartbeats.
- MCP server (OAuth + optional static bearer token) so Claude or another AI can read data and run actions.
- Mock mode with seed data so the whole app can be tested with no keys.

**Docs:** [SETUP-GUIDE.md](SETUP-GUIDE.md) is the phone setup guide, one step per screen. This README covers the design, the free limits and the risks.

---

## 1. Free services, limits and the closest limit to watch

| Service | Used for | Free limit | Closest limit to watch |
|---|---|---|---|
| **Vercel Hobby** | Hosts the pages and API routes | Personal use. About 1M function calls, 100 GB transfer, 4 CPU-hours a month. Function max duration 300 s (routes in this app set 60 s). Vercel Cron: once per day only. | CPU-hours/month. YouTube uploads use chunks of 8 MB, so a 100 MB video takes about 13 short runs. Vercel Cron is only a daily backup. |
| **cron-job.org** | Calls `/api/cron/tick` every 5 minutes | Free, up to once a minute. 30 s timeout per call. Last 50 runs kept. A job is switched off after 25 failures in a row. | The 30 s timeout. The tick does one short step per post, one 8 MB chunk per run, and at most 5 DM entries per run. |
| **Neon Postgres** | All data: posts, runs, heartbeats, stats, comments, flows | 1 GB storage, 100 compute-hours/month per project. Scales to zero after 5 min idle. | Compute hours. A 5-minute tick wakes it for seconds at a time (well under 100 h/month for one user). |
| **Cloudinary (free plan)** | Video files, secure links for Instagram/YouTube, poster pictures, signed phone uploads, file delete | No card. **25 credits a month**, shared three ways: **1 credit = 1 GB stored, or 1 GB delivered, or 1,000 transformations**. Up to **100 MB per video**. Admin API about 500 requests/hour. | The 25 shared credits. 1 GB stored for a month = 1 credit. Every 1 GB delivered (views, Instagram fetch, YouTube chunks reading the file) = 1 credit. So files auto-delete 3 days after posting, and the app never plays video. The Limits page shows used credits next to 25. |
| **Google Gemini API** | Reports | Free tier, no card. Model limits vary and show in AI Studio. Reports use the flash-lite model (about 500 requests/day); advice uses the flash model (about 20 requests/day). | Requests/day on the smart model. Each report is 1 request. Free-tier prompts may be used by Google to improve its products. |
| **YouTube Data API** | Uploads, stats, comments, optional analytics | 100 uploads/day (1 unit each), 100 searches/day, 10,000 units/day for other calls. | 10,000 units/day for stats and comments. Uploads have their own bucket. |
| **Instagram API (Meta)** | Publishing, stats, comments, webhooks, DMs | No cost. 750 private replies/hour to comments; 1 private reply per comment within 7 days; replies within 24 h of the person's last message; ~100 text DMs/second. Standard Access is free for your own account. | The 24 hour window and the one-private-reply rule. Free with Standard Access for your own account. Webhooks from people without an app role are the one risk (see section 5). |
| **GitHub** | Code repository for Vercel | Free private repositories. | Nothing close for one user. |

The app has a **Free services and limits** page (in the app: More → Free services and limits) that lists each service, what it is for, the free limit, the closest limit to watch, and an estimate from your own rows and files.

## 2. Architecture

- One Next.js 15 app (App Router) on Vercel. Pages are mobile-first client components. All logic is in server route handlers under `src/app/api`.
- Database access goes through one repository interface (`src/lib/repo.ts`) with two backends: Neon (`src/lib/pg.ts`) and in-memory demo data (`src/lib/mock.ts`).
- Tokens are encrypted with AES-256-GCM before they are stored (`src/lib/crypto.ts`, key from `TOKEN_ENC_KEY`).
- Uploads: the server signs a Cloudinary upload (`folder` + `timestamp`, SHA1 with the API secret, valid 1 hour) and the phone POSTs the file straight to Cloudinary. Vercel never carries the file. Only the Cloudinary public id and the secure URL are stored. The 100 MB per video limit is checked on the phone before upload and again on the server. Accounts: `accounts` table, max 3 connected per provider.
- Auto-delete: a daily tick step (`storage:delete` run rows) deletes the Cloudinary file 3 days after every non-cancelled post of that video succeeded. A post that is scheduled, working, retrying or failed keeps the file, and a post with `keep_file` keeps it too. Deleting marks the video `deleted` and keeps the record, caption, stats and links.
- Every automation step writes a row to `automation_runs` and heartbeats to `heartbeats`. The health check reads only those rows.

### Why the scheduler is built this way (Vercel Hobby limits)

- Vercel Hobby cron runs **once a day**, at any point inside the scheduled hour, and Vercel does not retry failed runs. So Vercel Cron only calls `/api/cron/tick` once a day as a backup.
- **cron-job.org** calls the same URL every 5 minutes with the `CRON_SECRET` (30 s timeout). The tick is short by design:
  - at most 2 due posts per tick; each post moves **one step** (YouTube: one 8 MB chunk, resumable upload position saved in `upload_sessions`; Instagram: create container, then check status, then publish);
  - at most 5 DM entries per tick (follow check, retry, follow-up);
  - stats sync only if the last successful sync was more than 6 hours ago.
- "Post now" uses `/api/posts` → `drivePost`, which loops YouTube chunks inside one server call (45 s budget) for instant uploads.
- All steps are safe to repeat. `claimDuePosts` and `claimDueEntries` take a 10-minute lease in the database (`FOR UPDATE SKIP LOCKED` on Postgres) so two runs cannot work on the same post or entry.
- Retries: posts retry after 1, 5 and 15 minutes; the 4th failure marks the post **failed** and stops. DM steps retry every 5 minutes; the 4th failure marks the entry failed. A post or entry can be retried by hand.
- A post due at 10:03 starts at about 10:05.

## 3. Health check (three plain questions)

`getHealth()` in `src/lib/health.ts` builds the answers only from `heartbeats` and `automation_runs`:

1. **Did the scheduler run?** Fresh heartbeat from a `tick:*` source ≤ 15 min → OK; ≤ 90 min → Late; older or none → stopped / never.
2. **Did posting work?** Compares the newest `post:*` run with status `ok` against the newest `post:*` error. If the error is newer → Needs attention with the error text. Overdue `scheduled` posts also raise attention.
3. **Did DM automation work?** Idle if no flow is on or no `webhook:instagram` heartbeat has ever arrived ("not proven"). Error newer than success → Needs attention. A newer failed public comment reply (`comment:reply`) also turns it to Needs attention with the reason. Otherwise OK with the last success time.

Statuses shown in the app and to Claude: `OK`, `Needs attention`, `Late or stopped`, `Not proven yet`. The app never says OK without a stored record.

## 4. DM automation: what is real and what is not

**Follow check: real but conditional.**

- Real field: `GET https://graph.instagram.com/{version}/{igsid}?fields=is_user_follow_business,username` (Instagram User Profile API, Instagram Login setup). Permissions: `instagram_business_basic` + `instagram_business_manage_messages`.
- The API answers only after the person interacts in the DMs (sends a message, or taps an icebreaker/menu). A comment alone is not consent; Instagram returns "User consent is required to access user profile".
- The app: sends the prompt with two buttons (template button message: `web_url` "Visit profile" + `postback` "I'm following"). On a tap or reply, it calls the API.
  - true → `follow_confirmed = true`, link DM sent. **Only this path shows "Follow confirmed".**
  - false → re-check every minute, up to 4 checks, then code-word method.
  - consent refused → one short DM asks the person to follow and reply with the code word (default `DONE`). Their reply opens the 24 h window and gives consent; the app checks again and sends the link only on a true answer.
  - new follows can read false for a moment; that is why there are 4 checks.
  - Meta docs list messages, icebreakers and menu as consent, not button taps. If a tap is refused, the app falls back to the code word automatically.
- If the template with buttons is rejected in a private reply, the app falls back to a text prompt with the code word.

**Follow gate (exact behaviour)**

- The DM after the keyword has two buttons: "Visit profile" and "I'm following". The tap runs the real `is_user_follow_business` check. True → link DM. False → one reminder asking them to follow and reply "DONE"; a "DONE" reply triggers another real check. If Instagram refuses the check, the status is said plainly and the code-word path is used. "Follow confirmed" is never shown without a true API answer. The flow card shows stages with counts.
- If the consent is refused or the check stays false after 4 tries, only those paths go to the code word.

**Comment auto-reply (new)**

- When a keyword comment matches and the prompt DM goes out, the app replies under that comment automatically (`POST /{comment-id}/replies`). The text is the flow's `auto_reply_text` (default `link dm me bheja hai, dm check karo`), rewritten by Gemini in the owner's voice when voice samples are saved in More → Owner voice. Rules for the rewrite: one short sentence, casual, same language and tone as the samples, no em dashes, no AI phrases, no emoji spam. Without samples the exact text is used.
- If the public reply fails, the reason is stored on the DM entry, written to the DM event list, logged as a failed `comment:reply` run, and shown on the health card. The prompt DM is still counted normally.

**Comment moderation and old comments (new)**

- The tick checks new comments: banned words first (no AI call), then one Gemini batch (up to 25 Instagram comments) flags spam or abuse. Hidden comments get `hidden_at`, `hide_reason` and a `comment:hide` run row; the owner can undo one hide in Stats → Comments (`hide=false`). YouTube comments cannot be hidden through its API, so they are marked checked only.
- "Reply to old comments" (Stats → Comments, or MCP `reply_old_comments`) answers comments older than 7 days with no reply yet, once per comment, in the owner's voice, on Instagram (public reply) and YouTube (`comments.insert`, 50 quota units each). A daily cap (default 20, set in More) is stored in `kv` as `old_reply_count:<date>`. Hidden comments and the owner's own comments are skipped.
- Flows belong to one Instagram account (`account_id`); each DM flow editor shows it.

**Other honest limits**

- Comment trigger: the first DM is a **private reply** to the comment. Meta allows **one** per comment, within 7 days. A comment-only person cannot get a follow-up reminder (Meta allows follow-ups only after the person replies or taps, inside 24 hours of that action).
- "Any comment" and keyword matching ignore capital letters; "whole word only" is the default.
- One entry per person per flow per post; the owner's own comments are ignored; duplicate webhooks are ignored.
- "Did not open" is really "did not click or tap": Instagram gives no read data. Link clicks are counted through `/api/r?e=<entry>&u=<link>` (needs `APP_URL`).
- The follow-up goes out once, at `follow_up_delay_minutes` (default 1200 = 20 h, max 1400) after the person's last reply, and never past 24 h minus 5 min.
- `specific_post` needs the Instagram media id; `next_post` locks onto the first post or Reel that gets a comment after the flow is turned on.

**Extra Meta setup**

- Permission added for DMs: `instagram_business_manage_messages` (plus `instagram_business_basic`, `instagram_business_manage_comments` already used for comments).
- Webhook fields: `comments`, `messages`, `messaging_postbacks` (`message_echoes` is harmless).
- The app must be **Live**. Webhooks do not arrive to an app in Development mode. This also refreshes the Instagram token need.
- App Review: Meta's table says an app used only for the owner's own account needs **Standard Access and no App Review**. Advanced Access (App Review + Business Verification) is for serving other people's accounts. Cost stays $0 either way; App Review only costs time.
- **Known risk:** Meta's webhook pages also say that without Advanced Access, webhooks may only arrive from people with a role on the app. Some developers report Standard Access + Live delivers comment and message webhooks from everyone; some report they do not. Test with a second Instagram account right after connecting (SETUP-GUIDE part F). If webhooks do not arrive from the second account, the options are (a) submit App Review for Advanced Access with a screen recording, or (b) keep comment flows with comment polling, and pause Story-reply and DM-keyword flows.

## 5. MCP server

- URL: `https://<your-app>.vercel.app/api/mcp` (Streamable HTTP, JSON-RPC 2.0, stateless).
- Auth: OAuth 2.1-style flow with dynamic client registration, PKCE (S256), a passphrase consent page (`MCP_PASSPHRASE` or `APP_PASSPHRASE`), and 90-day bearer tokens. Metadata at `/.well-known/oauth-authorization-server` and `/.well-known/oauth-protected-resource`. An optional static `MCP_TOKEN` bearer is also accepted.
- Tools (39): `health_check`, `get_dm_automation_health`, `list_accounts`, `request_upload_link`, `check_upload`, `post_to_platforms`, `get_post_status`, `add_video_from_url`, `list_dm_flows`, `get_dm_flow`, `create_dm_flow`, `update_dm_flow`, `set_dm_flow_enabled`, `get_dm_flow_stats`, `list_dm_entries`, `list_dm_events`, `list_posts`, `get_post`, `list_videos`, `schedule_post`, `publish_now`, `retry_post`, `cancel_post`, `get_stats`, `get_data_summary`, `list_youtube_channels`, `list_my_youtube_videos`, `get_youtube_video`, `update_youtube_video_metadata`, `set_youtube_video_thumbnail`, `get_comments`, `run_moderation`, `reply_old_comments`, `get_reports`, `run_analysis`, `suggest_caption`, `run_sync`, `run_tick`, `list_runs`.
- YouTube video metadata (Claude edits the owner's own videos): `list_youtube_channels` lists the connected YouTube account's channels; `list_my_youtube_videos` lists its videos with id, title, description, tags and publish time; `get_youtube_video` reads one video's full snippet and statistics; `update_youtube_video_metadata` changes title only, description only, or both (tags optional) — every snippet field not sent is preserved exactly per YouTube Data API v3; `set_youtube_video_thumbnail` sets a thumbnail from a base64 JPEG. All require a connected YouTube account; the AI must pick the account when more than one is connected.
- Upload loop (the main way the owner works): in Claude the owner says "upload my reel to Instagram and YouTube". `request_upload_link` returns `https://<app>/upload?t=<token>` (single use, 30 minutes). The owner opens it on the phone, picks the file (checked against 100 MB before upload), uploads straight to Cloudinary, and says "ho gayi" in Claude. Then `check_upload` reports arrival, size, id and status; `post_to_platforms` posts to Instagram, YouTube or both with caption/description, account and optional schedule time; `get_post_status` shows the result and when the file will auto-delete. The server refuses `post_to_platforms` until the video status is `ready`.
- The server instructions tell the AI to report `health_check` exactly as returned, never say "follow confirmed" unless the data says so, never post before `check_upload` says arrived, and to write captions itself (suggest_caption only when asked).

## 6. Mock mode (test with no keys)

- Turn on: set `MOCK_MODE=1` in Vercel → Settings → Environment Variables (or in `.env.local` for local use) and redeploy / restart. Also set `APP_PASSPHRASE` (login) and `MCP_PASSPHRASE` (Claude login).
- Turn off: remove `MOCK_MODE` or set `MOCK_MODE=0`, then redeploy. Nothing else changes.
- What mock mode fakes: YouTube/Instagram publishing, Gemini reports (clearly labelled demo reports), sync, DM sending (message ids `mock_mid_...`), follow check truth (a server-side mock set, not the API). It never calls a real platform or Gemini.
- Seed data: four accounts (2 YouTube, 2 Instagram, each with a colour), four videos (one already eligible for the 3-day auto-delete), seven posts (posted, scheduled, failed, due, keep-file), 10 days of stats and comments, two unchecked spam comments and old comments (>7 days, no reply), three DM flows (with auto-reply variants) and entries, run log and heartbeats.
- Demo controls on Home: simulate comment, DM keyword, follow-button tap, link click, demo tick, reset. They call the same `handleComment` / `handleMessage` / `handleLinkClick` / `runTick` code as the real webhook and scheduler.
- Mock data lives in server memory and resets when the process restarts.

## 7. Security

- All secrets are server-side environment variables. No key ever reaches the browser; `/api/state` returns booleans for "is this set", never values.
- The phone login sets an HMAC-signed HttpOnly cookie (`APP_PASSPHRASE`). Every app API route checks it; `/api/cron/tick` checks `CRON_SECRET`; `/api/webhooks/instagram` checks `X-Hub-Signature-256` with `IG_APP_SECRET` outside mock mode; `/api/mcp` checks the OAuth or static bearer token; `/api/r` only records a click and redirects to http(s) URLs.
- Platform tokens are stored AES-256-GCM encrypted (`TOKEN_ENC_KEY`). Disconnecting clears them.
- Set `APP_URL` so link tracking and OAuth redirects use the exact https address.

## 8. Environment variables

See `.env.example`. Names:

`APP_PASSPHRASE`, `APP_SECRET`, `TOKEN_ENC_KEY`, `APP_URL`, `MOCK_MODE`, `CRON_SECRET`, `DATABASE_URL`, `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, `CLOUDINARY_FOLDER` (optional, default `creator-hub`), `GEMINI_API_KEY`, `GEMINI_MODEL_ADVICE`, `GEMINI_MODEL_FAST`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `IG_APP_ID`, `IG_APP_SECRET`, `IG_WEBHOOK_VERIFY_TOKEN`, `IG_API_VERSION` (optional, default `v26.0`), `MCP_TOKEN` (optional), `MCP_PASSPHRASE`, `YT_CHUNK_BYTES` (optional), `YT_PRIVACY` (optional, default `public`).

Aliases accepted: `META_APP_ID` / `META_APP_SECRET` for `IG_APP_ID` / `IG_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` for `IG_WEBHOOK_VERIFY_TOKEN`.

## 9. Local development

```bash
npm install
cp .env.example .env.local   # then set MOCK_MODE=1, APP_PASSPHRASE=demo, APP_URL=http://localhost:3000, MCP_PASSPHRASE=demo
npm run dev                  # http://localhost:3000, log in with "demo"
npm run typecheck
npm run build
node scripts/init-db.mjs     # optional: create tables in a real Neon database (the app also does this on first request)
```

## 10. Data model (tables)

`kv` (MCP clients, codes, tokens, settings, upload tokens, Cloudinary usage cache, old-reply daily counts), `accounts` (max 3 connected per provider; tokens are encrypted), `videos` (Cloudinary public id + secure URL + size + status ready/deleted), `posts` (one row per platform target, with `account_id` and `keep_file`), `upload_sessions` (YouTube resumable URL + byte offset), `automation_runs`, `heartbeats`, `video_stats`, `account_stats`, `comments`, `reports`, `dm_flows`, `dm_entries`, `dm_messages`, `dm_events`. Full DDL: `src/lib/schema.ts`.

## 11. Limits and risks to remember

1. Phone-only setup: most consoles work in Chrome on Android; some screens need "Desktop site" in the Chrome menu.
2. Google OAuth app in "Testing" mode: refresh tokens expire after 7 days. Set publishing status to "Production" (the unverified app warning is fine for your own account).
3. Meta webhook delivery from people without an app role (section 4) — test first with a second account.
4. Scheduler timing: posts start within about 5 minutes. cron-job.org has a 30 s timeout and disables a job after 25 failures in a row; the daily Vercel backup tick and the health card show if it stops.
5. Vercel Hobby is for personal, non-commercial use.
6. Gemini free-tier limits depend on the model and can change; the app falls back from the smart model to the fast model on quota errors and never saves a fake report when the real call fails.
7. Cloudinary gives 25 shared credits a month (storage + delivery + transformations). The 3-day auto-delete and no in-app player keep delivery low; the Limits page shows used credits. Delete videos you do not need and turn on "keep the file" only when you must.
8. Instagram token: long-lived tokens last 60 days; the tick refreshes them when fewer than 2 days remain.
9. Real platform calls (YouTube upload, Instagram publish, DMs) were not tested from the build environment without the owner's accounts. The setup guide ends with tests for each.
