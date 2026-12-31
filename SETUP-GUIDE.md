# Creator Hub: phone setup guide (Android)

This guide is written for a person who has never opened Google Cloud or Meta for Developers. Do it in order. Each step happens on one screen.

**How to use this guide**

- Use Chrome on your Android phone. If a website looks broken or a button is missing, tap the Chrome menu (⋮) and turn on **Desktop site**, then reload.
- Keep your passphrases and keys out of chats, notes apps you share, and screenshots. Type each value straight into the Vercel field named in the step.
- When a step says "save as NAME", it means: in Vercel, open your project, then **Settings → Environment Variables → Add**, type NAME in "Key", paste the value in "Value", tick **Production** (and Preview), and press **Save**.
- Values you invent (random strings): `APP_SECRET`, `TOKEN_ENC_KEY`, `CRON_SECRET`, `IG_WEBHOOK_VERIFY_TOKEN`, `MCP_PASSPHRASE`, `APP_PASSPHRASE`. Ask the assistant to generate them into your project secrets, or use any password generator with letters, numbers and symbols (32 characters or more). Never send them in the chat.
- "Redeyeploy" means: Vercel → your project → **Deployments** → newest one → ⋮ → **Redeploy**. Environment variable changes only take effect after a redeploy.

---

## Part A. Publish the app

**Step 1. Screen: github.com/signup**
Open Chrome and create a GitHub account. Use your email and a strong password.

**Step 2. Screen: GitHub → New repository**
Tap **+** (top right) → **New repository**. Name it `Grow gai`. Choose **Private**. Do not tick any "Add a README" box. Tap **Create repository**.

**Step 3. Screen: GitHub → your new empty repository**
Copy the URL from the address bar (it looks like `https://github.com/yourname/Grow-gai`). Save it as the project secret `GITHUB_REPO_URL` and also create a fine-grained token: tap your picture → **Settings** → **Developer settings** (Desktop site may be needed) → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**. Repository access: **Only select repositories** → `creator-hub`. Permissions: **Contents: Read and write**. Generate, copy the token, save it as the project secret `GITHUB_TOKEN`. The code is written already; the assistant pushes it to this repository. You can revoke the token after the first deploy.

**Step 4. Screen: vercel.com/signup**
Sign up with **Continue with GitHub**. Authorise Vercel. Choose the **Hobby** plan.

**Step 5. Screen: Vercel → Add New → Project**
Find `Grow gai` in the list and tap **Import**. Do not change the framework (it shows Next.js). Open **Environment Variables** and add these three before the first deploy:
- `APP_PASSPHRASE` = the passphrase you will type to log in to the app.
- `APP_SECRET` = random string, 32+ characters.
- `TOKEN_ENC_KEY` = another random string, 32+ characters.

Tap **Deploy**. Wait for "Congratulations".

**Step 6. Screen: Vercel → your project → Domains / Deployment**
Copy your app address (looks like `https://creator-hub-xxxx.vercel.app`). Save it as the environment variable `APP_URL` (exact address, no slash at the end). Add `MOCK_MODE` = `1` for now. Tap **Redeploy** after adding variables.

**Step 7. Screen: your app address in Chrome**
Open the address. Log in with `APP_PASSPHRASE`. You see the Home page with three health answers and a yellow "Mock mode is ON" banner. The app works with demo data. Keep mock mode on until Part I.

---

## Part B. Database (Neon)

**Step 8. Screen: neon.com/signup**
Sign up (Google or email). No card is needed.

**Step 9. Screen: Neon Console → New Project**
Name it `creator-hub`. Pick the region closest to you. Create.

**Step 10. Screen: Neon → Connection string**
In the "Connect" box, choose the branch `main`, the database `neondb`, and the role that ends in `_owner`. Tap **Copy** (the string starts with `postgresql://`). Save it as `DATABASE_URL`.

**Step 11. Screen: Vercel → Settings → Environment Variables**
Check `DATABASE_URL` is there. Redeploy. The tables are created by the app on the first request.

---

## Part C. Video storage (Cloudinary, free plan, no card)

**Step 12. Screen: cloudinary.com/users/register/free**
Sign up with your email (or Google). Pick the **Free** plan. **No card is needed.** Confirm your email if Cloudinary asks.

**Step 13. Screen: Cloudinary Console → Dashboard**
At the top you see **Cloud name**, **API Key** and **API Secret** (tap the eye to show the secret). Copy each one:
- **Cloud name** → save as `CLOUDINARY_CLOUD_NAME`
- **API Key** → save as `CLOUDINARY_API_KEY`
- **API Secret** → save as `CLOUDINARY_API_SECRET`

**Step 14. Screen: Vercel → Environment Variables**
Add the three Cloudinary variables. Optional: add `CLOUDINARY_FOLDER` = `creator-hub` (the folder name inside Cloudinary where videos are stored). Redeploy.

**Step 15. Screen: Cloudinary Console → Dashboard → Programmable Media / usage**
Check the plan says **Free** and shows **25 credits per month**. Remember the rule: 1 credit = 1 GB stored, or 1 GB delivered, or 1,000 transformations. Each video can be up to **100 MB**. The app shows used credits next to 25 on its **More → Free services and limits** page.

**Step 16. Screen: Vercel → Environment Variables**
Check the three Cloudinary variables are there and spelled exactly as above. Redeploy.

**Step 17. Screen: your app → More → Setup checklist**
After redeploy, the line "Cloudinary (CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET)" should say **set**. If you still have old `R2_*` variables from an older setup, delete them; the app does not use them anymore.

---

## Part D. Gemini (AI reports)

**Step 18. Screen: aistudio.google.com/app/apikey**
Sign in with your Google account. Tap **Create API key**. Choose "Create API key in new project" if asked. Copy the key. Save it as `GEMINI_API_KEY`. Do not tick any billing or upgrade.

**Step 19. Screen: Vercel → Environment Variables**
Add `GEMINI_MODEL_ADVICE` = `gemini-3.8-flash` and `GEMINI_MODEL_FAST` = `gemini-3.5-flash-lite` (you can change the model names later if Google changes them). Redeploy.

**Step 20. Screen: aistudio.google.com/rate-limit**
Optional: look at your daily limits for both models, so you know your own free numbers.

---

## Part E. Google Cloud and YouTube

**Step 21. Screen: console.cloud.google.com**
Open the address. Log in with the Google account that owns your YouTube channel. Accept the terms. Tap the project menu at the top → **New Project**. Name: `creator-hub`. Create.

**Step 22. Screen: Google Cloud → APIs & Services → Library**
Search `YouTube Data API v3`. Tap it → **Enable**.

**Step 23. Screen: Google Cloud → APIs & Services → Library**
Search `YouTube Analytics API`. Tap it → **Enable**. (This is optional but gives watch time in reports.)

**Step 24. Screen: Google Cloud → APIs & Services → OAuth consent screen**
Choose **External** → Create. App name: `Creator Hub`. User support email: your email. Developer contact email: your email. Save and continue.

**Step 25. Screen: Scopes**
Tap **Add or remove scopes**. Add:
`.../auth/youtube.upload`, `.../auth/youtube.readonly`, `.../auth/yt-analytics.readonly`.
Save and continue.

**Step 26. Screen: Test users**
Add your own Gmail address as a test user. Save and continue. Back on the summary page, find **Publishing status** and tap **Publish app** → confirm. (If the app stays in Testing, your YouTube login dies every 7 days. Published is better, even if Google shows an "unverified app" warning when you connect.)

**Step 27. Screen: APIs & Services → Credentials**
Tap **+ Create credentials** → **OAuth client ID**. Application type: **Web application**. Name: `Creator Hub Web`.
Under **Authorised redirect URIs**, tap **Add URI** and type your app address followed by `/api/connect/callback` (for example `https://creator-hub-xxxx.vercel.app/api/connect/callback`). Do not add anything else. Tap **Create**.

**Step 28. Screen: OAuth client created**
Copy the **Client ID** → save as `GOOGLE_CLIENT_ID`. Copy the **Client secret** → save as `GOOGLE_CLIENT_SECRET`.

**Step 29. Screen: Vercel → Environment Variables**
Check both are added. Redeploy.

---

## Part F. Meta app and Instagram

Before you start: in the Instagram app, open **Profile → menu (☰) → Settings → Account type and tools → Switch to professional account**. Choose **Creator** (free). You also need a Facebook account for the developer site.

**Step 30. Screen: developers.facebook.com**
Open the address. Log in with Facebook. Tap **Get started** and register as a developer (confirm your email/phone).

**Step 31. Screen: Meta for Developers → My Apps → Create App**
Use case: **Manage messaging & content on Instagram** (or "Other" → Business). App name: `Creator Hub`. Contact email: your email. Create.

**Step 32. Screen: App Dashboard → Add products → Instagram**
Tap **Set up** on **Instagram**. In the Instagram product, choose **API setup with Instagram Login** (not Facebook Login).

**Step 33. Screen: Instagram → API setup with Instagram login → Permissions**
Make sure these are added: `instagram_business_basic`, `instagram_business_content_publish`, `instagram_business_manage_comments`, `instagram_business_manage_insights`, `instagram_business_manage_messages`. Save.

**Step 34. Screen: Instagram → API setup with Instagram login → Business login settings / OAuth redirect URI**
Add your redirect URI: `https://creator-hub-xxxx.vercel.app/api/connect/callback` (the same address as in Step 27). Save.

**Step 35. Screen: App settings → Basic**
Copy the **App ID** → save as `IG_APP_ID`. Copy the **App secret** (tap Show) → save as `IG_APP_SECRET`.

**Step 36. Screen: Instagram → Webhooks**
Set the **Callback URL** to `https://creator-hub-xxxx.vercel.app/api/webhooks/instagram`. Set the **Verify token** to a random string you saved as `IG_WEBHOOK_VERIFY_TOKEN`. Tap **Verify and save**. (If verification fails, check that `IG_APP_SECRET` and `IG_WEBHOOK_VERIFY_TOKEN` are in Vercel and that you redeployed.)

**Step 37. Screen: Instagram → Webhooks → subscriptions**
Subscribe to: `comments`, `messages`, `messaging_postbacks`. (Add `message_echoes` too if it is offered.)

**Step 38. Screen: App Dashboard top bar → App Mode**
Switch the app to **Live** (the toggle shows Development / Live). Webhooks do not arrive to other people until the app is Live.

**Step 39. Screen: Vercel → Environment Variables**
Check `IG_APP_ID`, `IG_APP_SECRET`, `IG_WEBHOOK_VERIFY_TOKEN` are there. Redeploy.

**Step 40. Screen: your app → More**
Find the Instagram card and tap **Connect Instagram**. Log in with the Instagram Creator account. Approve all permissions. You return to the app with "Instagram connected".

---

## Part G. Scheduler (cron-job.org)

**Step 41. Screen: cron-job.org/signup**
Create a free account and confirm your email.

**Step 42. Screen: console.cron-job.org → Create cronjob**
Title: `Creator Hub tick`. Address: `https://creator-hub-xxxx.vercel.app/api/cron/tick`.
Schedule: **Every 5 minutes**.
In **Advanced**: timeout 30 seconds. Under **Headers**, add a header named `Authorization` with the value `Bearer ` followed by your `CRON_SECRET` (one space after Bearer).

**Step 43. Screen: Vercel → Environment Variables**
Make sure `CRON_SECRET` exists. Redeploy.

**Step 44. Screen: cron-job.org → your job → Test run**
Tap **Test run**. It should say HTTP 200. Then open your app → Home. The scheduler answer should change to "Yes. It ran just now" within 5 minutes.

---

## Part H. Turn mock mode off and run the first real checks

**Step 45. Screen: Vercel → Settings → Environment Variables**
Delete `MOCK_MODE` (or set it to `0`). Redeploy.

**Step 46. Screen: your app → log in**
Open the app. Log in with `APP_PASSPHRASE`. The yellow mock banner is gone. Open **More** and check the setup checklist: each line should say "set".

**Step 47. Screen: your app → Home**
Tap **Run tick now**. Read the result banner. Then return after 5 minutes: the scheduler line should say OK.

**Step 48. Screen: your app → Library**
Upload a short test video (under 100 MB). Wait for "ready". Choose **Instagram Reel**, pick the **Account**, tick **Post now** or schedule it one hour ahead. Watch the post card: Scheduled → Working → Posted. If it fails, the error text stays on the card. The app shows only a poster picture, never a video player.

**Step 49. Screen: your app → Library**
Repeat with **YouTube video**, on the YouTube account you want. Keep the first test video short (under 30 seconds). YouTube uploads in 8 MB chunks; a longer video takes several scheduler runs, or one "Publish now" run.

**Step 49a. Screen: your app → Library → a published post**
Look at the text under the video and the post. A video file deletes from Cloudinary 3 days after its post succeeded on all its platforms. If you want to keep a file, tick **Keep the file** on the post. The record, caption, stats and post link stay after the file is gone.

**Step 50. Screen: your app → Stats**
Tap **Sync stats and comments now**. The video stats and comments appear. Then tap **Get advice** on the Account tab. A Gemini report is saved.

**Step 51. Screen: your app → DM → + New flow**
Create a comment flow: trigger "Comment on any post or Reel", keyword `guide`, gate on, prompt text with your buttons, link DM text with your link. Save. Tap **Turn on**.

**Step 52. Screen: a second Instagram account (a friend's phone)**
Comment `guide` on your latest Reel. The prompt DM should arrive within seconds (check your Instagram inbox and the friend's Message Requests). Tap **I'm following** on the friend's phone after following. Your app → DM: the person moves to "Link sent" only if the API answered true. If the DM asked to reply `DONE`, reply `DONE`.

**Step 53. Screen: your app → DM**
Look at the flow card numbers: entered, DM, follow check, link, follow-up. If the comment produced no prompt at all, the webhook did not arrive: check that the app is Live, the webhook URL is exact, and the webhook is subscribed to `comments`. If `messages` events do not arrive from the second account, read README section 4 (Advanced Access or comment-only mode).

**Step 54. Screen: your app → More → Automation log**
Check the newest rows: `webhook`, `dm:comment`, `dm:follow_check`, `tick`, `post:*`, `sync`. Each has a status, a time and an error text when it failed.

---

## Part I. Connect Claude (MCP)

**Step 55. Screen: Vercel → Environment Variables**
Add `MCP_PASSPHRASE` = a passphrase you invent (different from the app login if you like). Redeploy.

**Step 56. Screen: Claude (the Android app or claude.ai in Chrome) → Settings → Connectors**
Tap **Add custom connector**. Name: `Creator Hub`. URL: `https://creator-hub-xxxx.vercel.app/api/mcp`. Save.

**Step 57. Screen: Claude opens a browser page "Connect Claude to Creator Hub"**
Type your `MCP_PASSPHRASE`. Tap **Allow access**. The page returns to Claude. The tools appear (health, posts, DM flows, stats, reports, logs).

**Step 58. Screen: Claude chat**
Type: **"Check if my automation is working."** Claude calls `health_check` and must answer the three questions: did the scheduler run, did posting work, did DM automation work. Each answer must show the last time it worked and the reason when it did not.

**Step 59. Screen: Claude chat**
Type: **"Show my DM flows and how many people got the link."** Claude calls `list_dm_flows` / `get_dm_flow_stats` and reports the numbers. Ask it to turn a flow off and on again to test control.

**Step 60. Screen: your app → More → Connect Claude**
Your MCP URL and OAuth details are shown there. Tokens last 90 days; when Claude asks you to reconnect, approve it again with `MCP_PASSPHRASE`.

---

## Part I-2. Upload and post through Claude (the main way)

**Step 61. Screen: Claude chat**
Type: **"Upload my reel to Instagram and YouTube."** Claude calls `request_upload_link` and gives you a link like `https://creator-hub-xxxx.vercel.app/upload?t=...`. The link works once and expires in 30 minutes.

**Step 62. Screen: Chrome on your phone → the upload link**
Open the link. Pick your video (the page says at once if it is over 100 MB), check the title, tap **Upload video**. The file goes straight from your phone to Cloudinary. Keep the page open until it says **Ho gayi!**.

**Step 63. Screen: Claude chat**
Type: **"ho gayi"**. Claude calls `check_upload` and sees the video arrived, its size and id. Then say the caption, title, account and time, for example: **"Post it to both now with caption ... on my main accounts"**, or **"Schedule Instagram for tomorrow 7 pm"**. Claude calls `post_to_platforms` and `get_post_status`. If you ask to post before the upload arrived, the app refuses.

**Step 64. Screen: Claude chat (optional)**
Type: **"Write a caption for this reel"** only when you want help. Claude calls `suggest_caption` (Gemini). Otherwise Claude writes the caption itself, and the app never auto-generates or overwrites it.

**Step 65. Screen: Claude chat (optional)**
To add a video that already has a public link, say: **"Add this video from this link and post it"**. Claude calls `add_video_from_url`. The same 100 MB limit applies.

---

## Part I-3. Edit YouTube video metadata and thumbnails through Claude

You can ask Claude to change the title, description, tags or thumbnail of a video **you already uploaded** on your connected YouTube account. Claude edits only the fields you name; everything else on the video is left exactly as it was.

**Step 66a. Screen: Claude chat (list your videos)**
Type: **"List the videos on my YouTube channel."** Claude calls `list_my_youtube_videos` and shows each video's id, title and publish date. If you have more than one YouTube account connected, Claude will ask which one to use — tell it.

**Step 66b. Screen: Claude chat (read one video)**
Type: **"Show me the details of video <id>."** Claude calls `get_youtube_video` and reads the current title, description, tags, category and view count. Claude uses this to know what exists before changing anything.

**Step 66c. Screen: Claude chat (change the title only)**
Type: **"Change the title of video <id> to \"New title\"."** Claude calls `update_youtube_video_metadata` with only the title. The description, tags and every other field stay exactly as they were.

**Step 66d. Screen: Claude chat (change the description only)**
Type: **"Change the description of video <id> to \"New description\"."** Claude calls `update_youtube_video_metadata` with only the description. The title, tags and every other field stay as they were.

**Step 66e. Screen: Claude chat (change title and description together)**
Type: **"Change the title and description of video <id> to \"New title\" and \"New description\"."** Claude sends both fields. Tags and everything else stay unchanged.

**Step 66f. Screen: Claude chat (set a thumbnail)**
Type: **"Set the thumbnail of video <id> to this image."** and paste or provide the image. Claude calls `set_youtube_video_thumbnail` with the image as base64. YouTube replaces the video's thumbnail with the image you give.

**What is preserved (important)**

- When you change only the title, the description, tags, category and languages are left exactly as YouTube has them.
- When you change only the description, the title, tags and category are left exactly as they were.
- Tags are only touched if you ask to set them; otherwise the existing tag list is preserved.
- These tools edit only **your own** videos on a **connected** YouTube account. The app never edits a video that belongs to someone else, and never edits a video on an account that is not connected.

**Limits to know**

- YouTube Data API v3: editing a video's snippet costs **1 quota unit** per call. The daily quota is 10,000 units, so editing metadata is cheap.
- Setting a thumbnail also costs **1 unit**.
- Titles are limited to 100 characters; descriptions to 5,000 characters; tags to 50 items, each 64 characters or less.

---

## Part K. Comment auto-reply, owner voice and moderation

**Step 66. Screen: your app → More → Owner voice and comments**
Paste **5 to 10 real replies you wrote**, one per line, in your own language and tone. Save. Gemini now writes the public reply under keyword comments in that voice (one short sentence, no em dashes, no AI phrases, no emoji spam). Without samples, the exact default text is used: `link dm me bheja hai, dm check karo`. You can change that text in each flow (DM → Edit flow → Comment reply text).

**Step 67. Screen: your app → DM → Edit flow**
Check the **Instagram account** the flow belongs to and the **Also reply under the keyword comment** checkbox. When a keyword comment arrives, the app sends the prompt DM and replies under the comment in the same run.

**Step 68. Screen: your app → Home → health card**
If a public reply fails, the DM answer says **Needs attention** with the reason. The same reason is on the DM page under the person and in **Recent DM events** (`comment_reply`).

**Step 69. Screen: your app → More → Owner voice and comments → Banned words**
Type words you never want under your posts (comma separated), for example `cheap followers, free gems`. Save. New comments are checked by the tick: banned words are hidden at once, other comments are checked by Gemini for spam or abuse. Hidden comments stay in the list in Stats → Comments with the reason, and an **Undo hide** button.

**Step 70. Screen: your app → Stats → Comments**
Tap **Reply to old comments**. One run answers comments older than 7 days that have no reply yet, once per comment, in your voice. It stops at the daily cap (default 20, change it in More). The button shows how many were used today.

---

## Part J. Mock mode, resets and troubleshooting

**Turn mock mode on:** Vercel → Environment Variables → add `MOCK_MODE` = `1` → Redeploy. Demo data appears; nothing real is touched. **Turn it off:** delete `MOCK_MODE` or set it to `0` → Redeploy.

**Reset demo data:** Home → "Reset demo data" (mock mode only).

| Problem | What to do |
|---|---|
| Scheduler says "Late or stopped" | Open cron-job.org → your job → check it is enabled and the Test run returns 200. Check `CRON_SECRET` in Vercel matches the header. |
| YouTube login dies after 7 days | Google Cloud → OAuth consent screen → Publishing status → Publish app. Then Connect YouTube again. |
| Instagram publish fails | Check the video link opens in Chrome (Cloudinary secure URL), the file is MP4 under 100 MB and 15 minutes, the account is Creator/Business, and the Cloudinary keys are set in Vercel. |
| Upload page says the link expired or was used | Ask Claude for a new upload link (`request_upload_link`). Links last 30 minutes and work once. |
| Upload fails with "over 100 MB" | The Cloudinary free plan takes up to 100 MB per video. Compress the video on the phone first. |
| Webhook verification fails | `IG_WEBHOOK_VERIFY_TOKEN` and `IG_APP_SECRET` in Vercel, redeployed, and the URL ends in `/api/webhooks/instagram`. |
| No comment DM arrives | App must be Live. Webhook subscribed to `comments`. Flow is ON and keyword matches (capital letters are ignored). Check the DM page events and the Automation log. |
| Follow check says "code word" instead of confirming | Normal when Instagram refuses the profile read. The person replies `DONE`; the app checks again. |
| Gemini report fails | Check `GEMINI_API_KEY`. Free daily limit reached: try again later, or use the other model. The app never saves a fake report when the real call fails. |
| Vercel deploy fails | Check you are on the Hobby plan and the code is the newest version. |
| You forgot a secret | Replace it in Vercel, redeploy, and log in again. Disconnecting a platform deletes its saved tokens. |
