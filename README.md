# Tangazo AI

**East Africa AI Content Studio & Social Auto-Poster SaaS.**

Tangazo AI turns one master avatar image + a short idea into a finished
**1080×1920, 30fps Swahili (`sw-TZ`) video** — script, voice, lip-sync,
captions, app-demo layouts — then lets the customer download the MP4 or post it
to TikTok, Instagram Reels and Facebook Pages on a schedule.

Built as a **serverless monorepo**: Cloudflare Pages + Workers + D1 + R2,
RunPod Serverless GPU, Groq, and a unified social posting API.

> **Status:** the full MVP is implemented and the production stack is deployed
> at `https://studio.sharuma.com` (English) and `https://sw.studio.sharuma.com`
> (Swahili). Live video rendering still needs `GROQ_API_KEY` and a RunPod
> endpoint; social posting needs the customer OAuth connections. See
> **Known limitations** before launch.

### Live deployment

| URL | Content |
|---|---|
| `https://studio.sharuma.com` | English UI (default) |
| `https://sw.studio.sharuma.com` | Swahili UI |
| `https://api.studio.sharuma.com` | Worker API |
| `https://media.studio.sharuma.com` | R2 public media domain |

---

## 1. What is included

| Area | What works |
|---|---|
| **Auth** | Email/password, PBKDF2 (100k iterations, Workers-safe), opaque HttpOnly sessions, logout, profile name |
| **Credits** | Append-only ledger, atomic debit with idempotency, refunds, signup bonus, top-ups |
| **Studio** | 4 modes (`1min_ad`, `app_demo_mobile`, `app_demo_desktop`, `5min_story`), avatar/screen upload, voice selection, live status polling |
| **AI** | Groq `openai/gpt-oss-120b` Swahili scripts, Llama Guard moderation, deterministic dev fallback |
| **Render** | RunPod dispatch, webhook + polling fallback, keyless Worker/R2 upload fallback, credit refund on failure |
| **GPU worker** | Edge-TTS + Azure/MMS fallback, EchoMimic hook, Whisper large-v3 ASS captions, FFmpeg layouts, R2 upload |
| **Library** | Preview, download MP4, script/caption modal, delete, retention date |
| **Social** | PostPeer and Bundle.social adapters, OAuth connect, account sync, disconnect, Post Now |
| **Autopilot** | Daily schedules with random jitter, target accounts, manual run, credit checks |
| **Bilingual UI** | English by default at `studio.sharuma.com`; complete Swahili build at `sw.studio.sharuma.com`; language switcher |
| **Payments** | Mock checkout, Settlo Pay (primary), Flutterwave/Selcom adapters, signed webhooks, idempotent crediting |
| **Scale** | Per-user active-video cap, staggered posts, moderation, R2 lifecycle, cost caps, observability hooks |

### Two modes

1. **Studio (download):** generate a video and download the `.mp4` without
   connecting any social account.
2. **Autopilot (optional):** connect social accounts, click **Post Now**, or
   schedule daily generation + posting.

---

## 2. Architecture

```text
┌──────────────────────────┐        ┌───────────────────────────────┐
│  Cloudflare Pages        │        │  Cloudflare Workers           │
│  Next.js 14 (static)     │◄──────►│  Hono API + D1 + R2 + Cron    │
│  Landing / Dashboard     │ cookie │  Auth, credits, videos,       │
│  Studio / Library        │        │  social, schedules, payments  │
└───────────┬──────────────┘        └───────┬───────────────┬───────┘
            │                               │               │
            │ presigned PUT/GET             │ RunPod API    │ PostPeer /
            ▼                               ▼               │ Bundle.social
┌──────────────────────────┐        ┌───────────────────────┴──────┐
│  Cloudflare R2           │        │  RunPod Serverless GPU       │
│  avatars, screens, MP4   │◄───────│  Edge-TTS -> lip-sync ->     │
│  public CDN + lifecycle  │ upload │  Whisper -> FFmpeg -> R2     │
└──────────────────────────┘        └──────────────────────────────┘
                                            │
                                            ▼
                                    Groq (scripts + Llama Guard)
```

**Why this shape:** no fixed VPS, no always-on GPU. Cloudflare handles the API
and cron; RunPod scales to zero; R2 has no egress fees; social posting is
pay-as-you-go.

---

## 3. Repository layout

```text
tangazo-ai/
├─ apps/
│  ├─ api/                 Cloudflare Worker (Hono), D1 schema, cron
│  │  ├─ migrations/0001_init.sql
│  │  ├─ src/lib/          auth, credits, groq, moderation, r2, runpod, social, payments, schedule
│  │  ├─ src/routes/       auth, uploads, videos, social, schedules, credits, dashboard, webhooks
│  │  └─ wrangler.toml
│  └─ web/                 Next.js 14 App Router + Tailwind (static export)
│     ├─ app/              landing, auth, dashboard pages
│     └─ components/       UI, shell, video card, upload box, post modal
├─ runpod-worker/          handler.py, Dockerfile, requirements, README
├─ infra/r2-cors.json      Browser upload CORS example
├─ .env.example            All environment variables
└─ README.md
```

---

## 4. Quick start (local, no paid APIs)

### Prerequisites

- Node.js 20+
- npm 10+
- (Optional) Python 3.10+ for the worker
- (Optional) Docker for the worker image

### 4.1 Install and configure

```powershell
cd C:\projects\tangazo-ai
npm install

Copy-Item apps\api\.dev.vars.example apps\api\.dev.vars -Force
Copy-Item apps\web\.env.local.example apps\web\.env.local -Force
```

The defaults already run in **mock mode**:

```env
RUNPOD_MODE=mock
PAYMENTS_MOCK=true
GROQ_API_KEY=            # empty -> deterministic mock script
```

### 4.2 Create the local D1 database

```powershell
npm run db:migrate:local
```

### 4.3 Run the API and web app

Terminal 1:

```powershell
npm run dev:api
# http://localhost:8787
```

Terminal 2:

```powershell
npm run dev:web
# http://localhost:3000
```

Open `http://localhost:3000`, register, and generate a video. With mock mode you
get a sample MP4, real credit debits/refunds, real scripts (mock), and a working
dashboard.

### 4.4 Smoke-test the API

```powershell
$s = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$body = @{ email = "demo@tangazo.test"; password = "TestPassword123!"; name = "Demo" } | ConvertTo-Json
Invoke-RestMethod http://localhost:8787/api/auth/register -Method Post -Body $body -ContentType application/json -WebSession $s
Invoke-RestMethod http://localhost:8787/api/auth/me -WebSession $s
```

### 4.5 Useful commands

```powershell
npm run typecheck        # API + web TypeScript
npm run build:web        # static export to apps/web/out
python -m py_compile runpod-worker/handler.py
```

---

## 5. Production deployment

### 5.1 Create Cloudflare resources

```bash
npx wrangler login

# D1
npx wrangler d1 create tangazo-db
# copy the database_id into apps/api/wrangler.toml

# R2
npx wrangler r2 bucket create tangazo-media
```

Update `apps/api/wrangler.toml`:

```toml
[[d1_databases]]
binding = "DB"
database_name = "tangazo-db"
database_id = "YOUR_REAL_ID"

[[r2_buckets]]
binding = "MEDIA"
bucket_name = "tangazo-media"
```

Apply migrations:

```bash
cd apps/api
npx wrangler d1 migrations apply tangazo-db --remote
```

### 5.2 Set Worker secrets

Run from `apps/api`:

```bash
npx wrangler secret put SESSION_SECRET          # 64 random hex chars
npx wrangler secret put GROQ_API_KEY
npx wrangler secret put RUNPOD_API_KEY
npx wrangler secret put RUNPOD_ENDPOINT_ID
npx wrangler secret put RUNPOD_WEBHOOK_SECRET
npx wrangler secret put R2_ACCOUNT_ID
npx wrangler secret put R2_ACCESS_KEY_ID
npx wrangler secret put R2_SECRET_ACCESS_KEY
npx wrangler secret put R2_BUCKET_NAME
npx wrangler secret put R2_PUBLIC_URL
npx wrangler secret put POSTPEER_API_KEY        # or BUNDLE_API_KEY
npx wrangler secret put POSTPEER_WEBHOOK_SECRET
npx wrangler secret put SETTLO_SECRET_KEY
npx wrangler secret put SETTLO_WEBHOOK_SECRET
# Optional legacy providers:
# npx wrangler secret put FLUTTERWAVE_SECRET_KEY
# npx wrangler secret put FLUTTERWAVE_SECRET_HASH
# npx wrangler secret put SELCOM_API_KEY
# npx wrangler secret put SELCOM_API_SECRET
# npx wrangler secret put SELCOM_VENDOR
```

Non-secret values (`APP_ENV`, `APP_ORIGINS`, `APP_URL`, `SOCIAL_PROVIDER`,
credit prices, `RUNPOD_MODE`, `PAYMENTS_MOCK`, retention days) live in
`[vars]` in `wrangler.toml`.

**Production values:**

```toml
[vars]
APP_ENV = "production"
APP_ORIGINS = "https://studio.sharuma.com"
APP_URL = "https://studio.sharuma.com"
COOKIE_SAMESITE = "Lax"      # app + api on the same registrable domain
COOKIE_DOMAIN = ".studio.sharuma.com"
PAYMENTS_MOCK = "false"
RUNPOD_MODE = "runpod"
SOCIAL_PROVIDER = "postpeer" # or "bundle"
```

> If you deploy the web on `*.pages.dev` and the API on `*.workers.dev`, they
> are different sites. Set `COOKIE_SAMESITE=None`, `COOKIE_DOMAIN` empty, and
> serve both over HTTPS. Custom subdomains under one domain are better.

Deploy:

```bash
cd apps/api
npx wrangler deploy
```

### 5.3 Deploy the web app to Cloudflare Pages

**Git-connected Pages project:**

| Setting | Value |
|---|---|
| Framework preset | Next.js (Static HTML Export) |
| Build command | `npm --workspace apps/web run build` |
| Build output directory | `apps/web/out` |
| Root directory | repository root |
| Environment | `NEXT_PUBLIC_API_URL=https://api.studio.sharuma.com` |

Or upload directly:

```bash
npm run build:web
npx wrangler pages deploy apps/web/out --project-name tangazo-web
```

Add `studio.sharuma.com` as a Pages custom domain and `api.studio.sharuma.com` as a
Worker custom domain. This deployment also includes:

| URL | Content |
|---|---|
| `https://studio.sharuma.com` | English UI (default) |
| `https://sw.studio.sharuma.com` | Swahili UI |
| `https://api.studio.sharuma.com` | Worker API |
| `https://media.studio.sharuma.com` | R2 public media/CDN |

The Worker routes proxy the two static sites (`studio` and `sw`) so the domains
do not depend on legacy zone redirects. The language switch links between them.

### 5.4 R2: public domain, uploads and lifecycle

1. **Public access:** connect a custom domain such as
   `media.studio.sharuma.com` to the R2 bucket. Do **not** use the `r2.dev`
   development URL in production.
2. **Uploads:** the API supports two modes. With `R2_ACCESS_KEY_ID` /
   `R2_SECRET_ACCESS_KEY`, browsers and RunPod use fast presigned S3 `PUT`s.
   Without those keys, the API streams uploads through the Worker into the R2
   binding: `/api/uploads/direct` for avatars/screens and
   `/api/internal/videos/:id/upload` for the final MP4. The current production
   deployment uses the keyless direct mode.
3. **CORS (only for the presigned S3 path):** allow your web origins to
   `PUT` and `GET`. Example in `infra/r2-cors.json`; apply it in the Cloudflare
   dashboard (R2 → bucket → Settings → CORS) or with the S3 CORS API.
4. **Lifecycle:** add a rule for prefix `videos/` that deletes objects after
   **14 days** (or 7/30, matching `VIDEO_RETENTION_DAYS`). Add a separate rule
   for `uploads/` if you want to purge old avatars/screens; keep them longer if
   customers reuse avatars.
5. Set `R2_PUBLIC_URL=https://media.studio.sharuma.com` so social APIs can fetch the
   MP4 directly. If the bucket is private, the API falls back to 7-day signed
   URLs, but some social providers reject very long URLs — a public custom
   domain is strongly recommended.

### 5.5 RunPod Serverless GPU

Follow **`runpod-worker/README.md`** for:

- build/push the image,
- create the 30 GB network volume,
- mount EchoMimicV3 / Hallo2,
- set `Active Workers=0`, `Max Workers=3–5`, `Idle Timeout=60–300`,
- set the endpoint ID and API key,
- configure the webhook URL:

```text
https://api.studio.sharuma.com/api/webhooks/runpod?token=RUNPOD_WEBHOOK_SECRET
```

Warm the endpoint before peak hours (07:30 EAT / 04:30 UTC) with
`{"input":{"action":"warmup"}}`.

### 5.6 Unified social API

**PostPeer (recommended for paid scale):**

```env
SOCIAL_PROVIDER=postpeer
POSTPEER_API_KEY=...
```

The API creates a PostPeer profile per customer, returns the OAuth connect URL,
and the dashboard polls `/api/social/sync` until the account appears. Posting
uses public MP4 URLs + `idempotencyKey`.

**PostPeer webhooks (recommended):** create one subscription with your API key:

```bash
curl -X POST "https://api.postpeer.dev/v1/notifications/" \
  -H "x-access-key: $POSTPEER_API_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "channel": "webhook",
    "eventTypes": [
      "post.scheduled", "post.published", "post.partial", "post.failed",
      "account.reauthorization_required", "account.disconnected"
    ],
    "webhook": { "url": "https://api.studio.sharuma.com/api/webhooks/postpeer" }
  }'
```

Copy the returned `notification.webhook.secret` into
`POSTPEER_WEBHOOK_SECRET`. The Worker verifies
`X-PostPeer-Signature` (`sha256=` HMAC of `<timestamp>.<rawBody>`), updates the
post status, refunds failed posts once, and marks accounts that need
reconnection. Duplicate deliveries are dropped by event id.

**Bundle.social (free start):**

```env
SOCIAL_PROVIDER=bundle
BUNDLE_API_KEY=...
```

The API creates one Bundle team per customer, generates the OAuth URL, syncs the
connected account, uploads media from URL, and creates the post.

Pricing reality (checked December 2026):

| Provider | Free | Paid |
|---|---|---|
| Bundle.social | 20 posts/month, 3 accounts per platform, API included | Pro $100/mo (10,000 posts) |
| PostPeer | 20 start credits | Standard $30/mo (6,000 credits) |

The free tiers are for testing. For 100+ customers, budget **$30–100/month**
for social posting. The provider is abstracted in `apps/api/src/lib/social.ts`
so you can swap it or add direct Meta/TikTok APIs later.

> **App review is a launch blocker.** Meta and TikTok require app review,
> business verification and AI-content labeling. Start that process before you
> need it. The adapters already send `isAiGenerated: true` where supported.

### 5.7 Payments — Settlo Pay

**Settlo Pay** is the primary aggregator for `studio.sharuma.com`. It accepts
M-Pesa, Mixx by Yas, Airtel Money, HaloPesa, bank transfers and TANQR through
one hosted checkout.

```env
PAYMENTS_MOCK=false
PAYMENT_PROVIDER=settlo
SETTLO_SECRET_KEY=sk_live_...
SETTLO_WEBHOOK_SECRET=whsec_...
SETTLO_API_BASE=https://api.settlopay.co.tz
SETTLO_VERSION=2026-04-29
```

Webhook URL to register in the Settlo dashboard:

```text
https://api.studio.sharuma.com/api/webhooks/settlo
```

The API verifies the `Settlo-Signature` header (`t=...,v1=...`), rejects
deliveries older than five minutes, checks the amount/currency, and credits
idempotently. Settlo requires an `Idempotency-Key` on every create; the adapter
uses `cs_<paymentId>`.

**Settlo key scopes:** the secret key needs `payments:write` for the direct
mobile-money flow (`POST /api/credits/mobile`). For the hosted checkout page it
also needs `checkout:write`; a key created for another product may return
`permission_denied`. Create a dedicated key in Dashboard → API keys if needed.

The Credits page supports both:
- **Pay with mobile money:** asks for the customer's number, sends an STK/USSD
  prompt, and verifies the payment on return. This needs only `payments:write`.
- **Card / checkout:** opens the Settlo hosted page. This needs `checkout:write`.

If `SETTLO_WEBHOOK_SECRET` is not configured yet, the Credits page verifies the
checkout session on return via `POST /api/credits/verify`; this fallback works,
but the webhook is still recommended for out-of-band payments.

Checkout flow:

1. Customer clicks **Nunua** on `/dashboard/credits`.
2. The Worker creates a Settlo **checkout session** (`POST /v1/checkout/sessions`).
3. Customer pays on Settlo’s hosted page.
4. Settlo sends `payment_intent.succeeded` and `checkout_session.paid`.
5. The Worker verifies the signature and adds credits exactly once.

Settlo’s published collection pricing is **2.5% at checkout plus VAT**, and
payouts are **2%**; confirm your merchant rate in your dashboard. There is no
sandbox: `sk_test_` and `sk_live_` both move real money. Test with a small live
top-up.

**Optional legacy adapters:** Flutterwave and Selcom are still in
`apps/api/src/lib/payments.ts`, but Settlo is the default. If you switch:

```env
PAYMENT_PROVIDER=flutterwave   # or selcom
FLUTTERWAVE_SECRET_KEY=...
FLUTTERWAVE_SECRET_HASH=...
```

Webhook URLs: `/api/webhooks/flutterwave` and `/api/webhooks/selcom`.

---

## 6. Environment variables

See `.env.example` for the full list. The important ones:

| Variable | Required | Notes |
|---|---|---|
| `SESSION_SECRET` | yes | 64+ random chars; signs OAuth state |
| `GROQ_API_KEY` | production | Scripts + moderation |
| `RUNPOD_API_KEY`, `RUNPOD_ENDPOINT_ID` | production | GPU dispatch |
| `RUNPOD_WEBHOOK_SECRET` | yes | Token in webhook URL; also signs direct uploads |
| `R2_ACCOUNT_ID`, `R2_BUCKET_NAME` | yes | R2 bucket |
| `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY` | optional | Enables presigned S3 uploads; otherwise the Worker streams uploads |
| `R2_PUBLIC_URL` | yes | Public media CDN, e.g. `https://media.studio.sharuma.com` |
| `API_PUBLIC_URL` | yes | `https://api.studio.sharuma.com` (direct upload URLs) |
| `POSTPEER_API_KEY` or `BUNDLE_API_KEY` | for autopilot | One provider |
| `POSTPEER_WEBHOOK_SECRET` | for PostPeer status sync | From the webhook subscription |
| `SETTLO_SECRET_KEY` | for payments | `payments:write` minimum; add `checkout:write` for hosted checkout |
| `SETTLO_WEBHOOK_SECRET` | optional | Enables webhook crediting; the return-page `/credits/verify` fallback works without it |
| `FLUTTERWAVE_*` or `SELCOM_*` | optional | Legacy adapters |
| `APP_ORIGINS` | yes | `https://studio.sharuma.com,https://sw.studio.sharuma.com` |
| `APP_URL` | yes | `https://studio.sharuma.com` |
| `COOKIE_SAMESITE`, `COOKIE_DOMAIN` | production | `Lax` + `.yourdomain` when same site |
| `CREDITS_PER_1MIN`, `CREDITS_PER_APP_DEMO`, `CREDITS_PER_5MIN` | tunable | Default 10 / 12 / 60 |
| `AUTOPILOT_CREDITS_PER_POST` | tunable | Default 2 |
| `MAX_ACTIVE_VIDEOS_PER_USER` | tunable | Default 3 |
| `VIDEO_RETENTION_DAYS` | tunable | Default 14 |
| `MODERATION_STRICT` | recommended `true` in production | Fail closed if Llama Guard is unavailable |
| `PAYMENTS_MOCK` | must be `false` | Mock rejects production |

Worker-only variables are documented in `runpod-worker/README.md`.

---

## 7. API surface

All routes are under `/api`:

```text
POST   /auth/register
POST   /auth/login
POST   /auth/logout
GET    /auth/me
PATCH  /auth/me

POST   /uploads/presign          avatar | screen
PUT    /uploads/direct           keyless R2 upload (signed)
PUT    /internal/videos/:id/upload  RunPod final MP4 upload (signed)
GET    /videos                   ?limit&offset&status
POST   /videos                   create generation job
GET    /videos/:id
GET    /videos/:id/download      302 to R2
DELETE /videos/:id
POST   /videos/:id/post          { account_ids: [] }
GET    /videos/:id/posts

GET    /social/providers
GET    /social/accounts
POST   /social/connect           { platform }
POST   /social/sync
DELETE /social/accounts/:id

GET    /schedules
POST   /schedules
PATCH  /schedules/:id
DELETE /schedules/:id
POST   /schedules/:id/run        generate now
POST   /schedules/:id/post-last  post the last video

GET    /credits
GET    /credits/packs
POST   /credits/checkout         { pack_id, provider? }
POST   /credits/mobile           { pack_id, phone } (Settlo mobile money)
POST   /credits/verify           { reference } (Settlo return-page fallback)
GET    /credits/payments

GET    /dashboard
GET    /health

POST   /webhooks/runpod?token=...
POST   /webhooks/postpeer
POST   /webhooks/settlo
POST   /webhooks/flutterwave
POST   /webhooks/selcom
```

Cron (`* * * * *`):

- every minute: dispatch up to 8 queued posts + start up to 8 due schedules;
- every 5 minutes: poll stale RunPod jobs;
- hourly: purge expired sessions;
- daily 03:00 UTC: mark expired videos, optional R2 cleanup.

---

## 8. Credit pricing and unit economics

Default prices (edit in env):

| Item | Credits | Indicative TZS |
|---|---:|---:|
| 1-minute ad | 10 | 1,000 |
| App demo | 12 | 1,200 |
| 5-minute story | 60 | 6,000 |
| Social post | 2 | 200 |

Packs: 100 credits / TZS 10,000; 300 / 25,000; 1,000 / 75,000; 5,000 / 300,000.

Rough infrastructure cost at 500 one-minute videos/month:

| Item | Estimate |
|---|---:|
| RunPod GPU (3–8 min/video, 4090-class) | $15–80 |
| R2 storage (20 MB/video, 14-day lifecycle) | <$1 |
| Groq scripts + moderation | $1–5 |
| Social API | $30–100 |
| WhatsApp/Meta | $20–100 |
| Domain + network volume | $3–5 |
| **Total infra** | **~$70–290** |

Add payment fees (2.5–4%), support time, and taxes. **Do not sell “1 video =
1 credit”** without a duration/quality cap; price by GPU-minute with margin,
especially for 5-minute stories.

---

## 9. Scale safeguards (and where they live)

1. **Staggered posting:** each post gets `scheduled_for = now + random(0..900s)`
   (`apps/api/src/lib/schedule.ts`), and cron dispatches 8 per minute. This
   avoids the 04:00 API spike.
2. **Content moderation:** Llama Guard before any credit debit/render
   (`apps/api/src/lib/moderation.ts`); heuristic fallback; `MODERATION_STRICT`
   for fail-closed behavior.
3. **TTS fallback:** Edge-TTS → Azure Speech → MMS-TTS
   (`runpod-worker/handler.py`). Edge-TTS is unofficial; Azure is the safer
   primary for commercial scale.
4. **R2 lifecycle:** delete `videos/` after 14 days; the dashboard shows the
   expiry date; `CLEANUP_ENABLED` adds a belt-and-braces cron.
5. **Atomic credits + idempotency:** unique ledger references, refunds on
   failed renders, idempotent payment crediting, unique post keys.
6. **Per-tenant caps:** max 3 active videos per user, max 10 target accounts per
   post/schedule, 50 req/min in-memory auth limiter (per isolate).
7. **Queue-depth UX:** the library shows processing status; add a real position
   from RunPod’s `/status` response if you need exact ETA.
8. **RunPod quota:** new accounts are often capped at 5 workers. Ask RunPod
   support for 20–50 after ~$20–50 of usage.

For **>500 videos or posts/day**, replace the cron fan-out with **Cloudflare
Queues** (one message per schedule/post, with `delaySeconds` for jitter) and
move the RunPod webhook processing to a queue consumer.

---

## 10. Security and compliance

- **Passwords:** PBKDF2-SHA256, 100k iterations (Cloudflare Workers' WebCrypto cap), per-user salt.
- **Sessions:** 32-byte opaque tokens, SHA-256 hashed at rest, HttpOnly,
  `SameSite=Lax` (or `None` + Secure for cross-site), 30-day expiry.
- **CSRF:** Origin allowlist on all cookie-authenticated mutations; webhooks
  use signatures/tokens.
- **Social tokens:** PostPeer/Bundle own the OAuth tokens. This app stores only
  account IDs and display metadata, which reduces breach impact. If you add
  direct Meta/TikTok OAuth, encrypt refresh tokens with AES-GCM and a key in
  Cloudflare Secrets Store.
- **R2:** browser uploads use short-lived presigned PUTs; the GPU worker gets a
  6-hour presigned PUT, not long-lived credentials.
- **Payments:** webhook signature verification + provider re-verification +
  idempotent ledger references.
- **Logging:** do not log tokens, passwords, full prompts from minors, or social
  account secrets.
- **Abuse:** block public-figure/deepfake requests; require consent for avatar
  uploads; add a manual review queue for repeated violations.
- **AI labels:** Meta, TikTok and YouTube require disclosure of realistic
  AI-generated media. The Bundle adapter sets `isAiGenerated`; extend the
  PostPeer/Direct adapters as the platforms add fields.
- **Tanzania PDPA 2022:** register/notify with the PDPC as required, publish a
  privacy policy, obtain consent for face/voice data, document cross-border
  transfers (Cloudflare/RunPod/Groq), and define retention.
- **Tax:** Tanzania VAT (18%) and TRA EFD receipts may apply to digital
  services. Confirm with an accountant; payment aggregators may handle part of
  this.
- **Consumer terms:** state credit expiry/refund policy clearly. “Credits never
  expire” is a deferred-revenue liability; consider 12-month expiry with notice.

---

## 11. Testing checklist

- [ ] `npm run typecheck` passes.
- [ ] `npm run build:web` produces `apps/web/out`.
- [ ] Local register → studio → mock video → download works.
- [ ] Credit debit and refund appear in the ledger.
- [ ] Mock checkout adds the correct credits once (repeat the call to verify idempotency).
- [ ] Schedule create → run now → post-last creates a queued post.
- [ ] `curl http://localhost:8787/api/health` returns `ok: true`.
- [ ] Invalid Origin on a mutation returns 403.
- [ ] RunPod `warmup` returns `status: warm`.
- [ ] A failed RunPod job marks the video failed and refunds once.
- [ ] R2 CORS allows a browser presigned PUT.
- [ ] R2 lifecycle deletes a test object after the retention period.
- [ ] Social OAuth connects and `/api/social/sync` lists the account.
- [ ] Post Now publishes to a test TikTok/IG/FB account.
- [ ] Payment webhook credits exactly once on replay.

---

## 12. Known limitations / TODO before launch

1. **EchoMimicV3 weights are not bundled.** The worker ships a still-avatar
   fallback. Mount the model and set `LIPSYNC_CMD`/`ECHOMIMIC_DIR` for real
   lip-sync. Review model licenses for commercial use.
2. **Selcom checksum** must be confirmed against your merchant docs; add order
   status reconciliation.
3. **No email verification, password reset, 2FA, or team/org roles yet.**
   Add before onboarding agencies.
4. **No invoice/receipt generation** or VAT reporting.
5. **No real queue**; cron fan-out is limited to 8/min. Move to Cloudflare
   Queues for high volume.
6. **Bundle.social adapter** was built from current docs but should be tested
   with a live key; API fields can change.
7. **PostPeer OAuth** has no documented redirect callback, so the dashboard
   polls `/api/social/sync` for up to 2 minutes after connect.
8. **Moderation fail-open by default.** Set `MODERATION_STRICT=true` in
   production.
9. **Video retention** is 14 days. Customers must download early; the UI says
   so. R2 lifecycle is the source of truth.
10. **No analytics/engagement sync** yet (views, likes, comments).
11. **RunPod cold start** can be 2–6 minutes. Warm the endpoint or use a hosted
    avatar API for the first version.
12. **Legal review** of PDPA, AI labeling, avatar consent and payment terms is
    required before public launch.
13. **Cloudflare Workers PBKDF2 cap:** Workers WebCrypto rejects PBKDF2 above
    100,000 iterations. The app uses 100k and has been verified with real
    register/login requests. Do not raise it without moving auth to a hosted
    provider; Workers Paid is still recommended for production headroom.

---

## 13. Launch checklist

**Accounts and keys**

- [ ] Cloudflare account + domain
- [ ] D1 database + R2 bucket + R2 custom domain
- [ ] Groq API key (paid tier recommended)
- [ ] RunPod account + $10–20 credit + 30 GB network volume
- [ ] PostPeer or Bundle.social account
- [ ] Flutterwave and/or Selcom merchant account
- [ ] Meta/TikTok developer apps (start app review early)
- [ ] WhatsApp Cloud API (if using WhatsApp support)

**Assets**

- [ ] 2 master avatars (consented, licensed)
- [ ] 15–20 second screen recordings of the dashboard
- [ ] logo, brand colors, domain, support email/WhatsApp
- [ ] privacy policy, terms, refund policy, AI disclosure text

**Before announcing**

- [ ] Real render on RunPod for all 4 modes
- [ ] Post to a private TikTok/IG/FB test account
- [ ] Payment test in sandbox and one live small top-up
- [ ] R2 lifecycle verified
- [ ] Backups: D1 export schedule, R2 versioning
- [ ] Sentry/Logpush/alerts for API errors, queue depth, RunPod failures
- [ ] Support runbook and refund process
- [ ] Cost alerts on Cloudflare, RunPod, Groq

---

## 14. License / attribution

This repository is your project scaffold. Third-party components have their own
licenses:

- Next.js, React, Tailwind CSS, Hono, Zod, aws4fetch
- Cloudflare Workers/D1/R2
- RunPod, Edge-TTS, Faster-Whisper, FFmpeg, EchoMimicV3/Hallo2, Wan 2.2
- Groq, PostPeer, Bundle.social, Flutterwave, Selcom

You are responsible for complying with each license, the social platforms’
terms, and Tanzania’s data-protection and tax laws.
