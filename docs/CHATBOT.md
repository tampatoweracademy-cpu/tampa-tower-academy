# Tampa Tower AI Assistant

A bilingual (English/Spanish) customer-information chatbot for www.tampatower.org,
running on Cloudflare Workers AI. It answers only from the Tampa Tower knowledge base
in this repository and sends visitors to the [contact page](https://www.tampatower.org/contact/)
for anything it can't confirm.

> **Status:** built and unit-tested on branch `feat/ai-chatbot`. **Not deployed.**
> Before launch, work through the [launch checklist](#launch-checklist).

---

## How it works

```
Browser (any page)                         Cloudflare Worker (same origin)
┌──────────────────────┐   POST /api/chat   ┌────────────────────────────────────────────┐
│ ChatWidget.astro     │ ─────────────────▶ │ 1 method / origin / content-type / size    │
│  src/chatbot/*.ts    │   JSON, ≤8 KB      │ 2 strict JSON schema (user/assistant only)  │
│  plain-text render   │                    │ 3 Turnstile session check (if configured)   │
│  memory-only history │ ◀───────────────── │ 4 rate limit: per visitor, then global      │
└──────────────────────┘   { reply, lang }  │ 5 guardrails: credentials, prompt extraction │
                                            │ 6 detect language (EN/ES)                   │
 All other paths (/, /about, images…) are   │ 7 retrieve 3 records + core (keywords)      │
 served from ./dist by Static Assets        │ 8 Workers AI (env.AI binding), 20 s timeout │
 without running the Worker.                │ 9 output filter: plain text, link allowlist,│
                                            │   prompt-leak check                         │
                                            └────────────────────────────────────────────┘
```

| Piece | File(s) |
|---|---|
| Knowledge base (source of truth) | `chatbot/knowledge.json` |
| System prompt (server-side only) | `chatbot/system-prompt.md` |
| Compiler/validator for both | `scripts/build-chatbot.mjs` → `worker/generated/content.ts` (git-ignored) |
| Worker entry + routing | `worker/index.ts` |
| Chat, session and config endpoints | `worker/chat.ts` |
| Validation / guardrails / retrieval | `worker/validate.ts`, `worker/guard.ts`, `worker/retrieve.ts`, `worker/text.ts` |
| Prompt assembly | `worker/prompt.ts` |
| Turnstile + signed sessions | `worker/session.ts` |
| Widget | `src/components/ChatWidget.astro`, `src/chatbot/widget.ts`, `render.ts`, `i18n.ts` |
| Cloudflare config | `wrangler.jsonc` |
| Tests | `test/*.test.ts` (Vitest, model mocked), `scripts/eval-chatbot.mjs` (real model) |
| CI | `.github/workflows/ci.yml` (test + build + dry-run, never deploys) |

### Why a Worker with Static Assets

The site is a fully static Astro build. A single Worker serves `./dist` exactly as before
and runs code **only** for `/api/*` (`assets.run_worker_first`). That gives a same-origin
endpoint (no CORS), and it supports the Workers **Rate Limiting** binding, which Pages
Functions do not (Cloudflare's Pages bindings page does not list it). Pages, the SEO
markup, the sitemap and all URLs are unchanged.

### Model

`@cf/meta/llama-4-scout-17b-16e-instruct`: multilingual, instruction-following, available
on the Workers Free plan. It is set in `wrangler.jsonc` → `vars.CHAT_MODEL`, so you can swap
it without code changes. One cheaper option worth trying in staging is
`@cf/google/gemma-4-26b-a4b-it`. Check https://developers.cloudflare.com/workers-ai/models/
before changing, because models get deprecated.

### Retrieval

`worker/retrieve.ts` normalizes the question (lowercase, no accents), matches it against
each record's English **and** Spanish keyword phrases, and sends the top 3 records plus the
short `core` record. The previous question is weighted lightly so follow-ups like "and how
much?" still work. The whole knowledge base is never sent. If answers start missing
relevant records, the fix is usually **more keywords** on the right record. Switch to
Cloudflare Vectorize + an embeddings model only if keywords can no longer keep up.

---

## Local development

Requires Node.js 22 (see `.nvmrc`).

```bash
npm install
npm test                 # unit tests (no Cloudflare account needed; model is mocked)
npm run dev              # Astro dev server, http://localhost:4321 (widget shows, API doesn't exist here)
npm run dev:worker       # full site + API via Wrangler, http://localhost:8787
```

`npm run dev:worker` builds the site, then runs the Worker locally. **Workers AI always runs
remotely**, even in local dev, so you must be logged in (`npx wrangler login`), and every
message uses your account's real neuron allocation.

To try Turnstile locally, copy `.dev.vars.example` to `.dev.vars` (Cloudflare's public
*test* keys that always pass) and run:

```bash
npx wrangler dev --var TURNSTILE_SITE_KEY:1x00000000000000000000AA
```

### Live answer check (real model)

```bash
npm run dev:worker                                   # terminal 1
npm run chatbot:eval                                 # terminal 2
npm run chatbot:eval -- https://tampa-tower-academy-staging.<account>.workers.dev
```

This runs the 16 acceptance questions from the brief against the real model and prints
every answer. **Read the answers**: the PASS/FAIL regexes catch obvious failures, not
subtle wording problems.

---

## Deployment

### 0. Find out how the site is deployed today (required, once)

The repository has no Wrangler config and no GitHub Actions, so the current setup lives in
the Cloudflare dashboard. Go to **Workers & Pages** and open the project that serves
`www.tampatower.org`:

- **It's a Worker** (the badge says Worker; *Settings → Build* shows the GitHub repo). Set
  `"name"` in `wrangler.jsonc` to that Worker's exact name. In *Settings → Build*, the
  build command should be `npm run build` and the deploy command `npx wrangler deploy`.
- **It's a Pages project.** This chatbot needs the Worker form. Move it as a separate,
  reviewed step: deploy the Worker to staging (below), verify it, then in the new Worker's
  *Settings → Domains & Routes* add `www.tampatower.org` and `tampatower.org`, and remove
  them from the Pages project. Keep the Pages project until the Worker has run cleanly for
  a while; it is your rollback.

### 1. Turnstile (recommended before production)

1. Dashboard → **Turnstile → Add widget**. Hostnames: `www.tampatower.org`,
   `tampatower.org` (plus the staging `*.workers.dev` hostname for staging). Mode: *Managed*.
2. Put the **site key** (public) in `wrangler.jsonc` → `vars.TURNSTILE_SITE_KEY`.
3. Store the secrets (never in git). Sign in first with `npx.cmd wrangler login`.
   ```powershell
   npx.cmd wrangler versions secret put TURNSTILE_SECRET_KEY --env=""
   node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" | npx.cmd wrangler versions secret put SESSION_SIGNING_KEY --env=""
   ```
4. Set `vars.REQUIRE_TURNSTILE` to `"true"`, so a missing secret disables the chat (fail
   closed) instead of silently dropping the protection.

**Current state (2026-11-28):** done. Widget "Tampa Tower chatbot" (Managed mode,
hostnames `tampatower.org` and `tampatoweracademy.workers.dev`), both secrets stored,
`REQUIRE_TURNSTILE` = `"true"`.

Gotchas we hit:
- **Use `versions secret put`, not `secret put`.** Git branch builds upload Worker versions
  that aren't live, and plain `secret put` refuses to run then (it would also deploy).
  `versions secret put` adds the secret without deploying, and later builds and the
  production deploy carry it forward.
- **Use `npx.cmd` / `npm.cmd` in PowerShell.** This PC's execution policy blocks the
  `npx.ps1` / `npm.ps1` wrappers.
- **Rotating the Turnstile secret:** Turnstile → widget → Edit → *Rotate Secret Key*
  (at most once every 2 hours; the old key keeps working briefly), then store the new
  value with the first command above.

Without Turnstile the chat still works, protected by rate limits only.

### 2. Staging (review before production)

```bash
npx wrangler login
npm run deploy:staging
```

This creates `tampa-tower-academy-staging` on a `*.workers.dev` URL, separate from the
real domain. Test it on a phone, a tablet and a desktop, with only the keyboard, and with a
screen reader. Run `npm run chatbot:eval -- <staging URL>`. The owner reviews the answers.

### 3. Production

Production deploys happen through the existing GitHub → Cloudflare integration when the
reviewed branch is merged into `main`. CI (`.github/workflows/ci.yml`) runs the tests, a
build and a `wrangler deploy --dry-run` on every pull request. It holds no Cloudflare
credentials and never deploys.

Manual alternative: `npm run deploy:production`.

### Rollback

- **Fastest (the chat only):** set `vars.CHAT_ENABLED` to `"false"` and deploy. The widget
  then shows "not available, please contact us", and nothing calls the model.
- **Whole Worker:** dashboard → Worker → **Deployments** → pick the previous version →
  *Rollback*, or `npx wrangler rollback`.
- **Code:** revert the merge commit on `main`; the Git integration redeploys.

---

## Maintaining the knowledge base

All company facts live in **`chatbot/knowledge.json`**. Each record looks like this:

```json
{
  "id": "tuition-fees",
  "title": "Tuition, fees and pricing",
  "status": "owner_confirmed",
  "publish": true,
  "last_reviewed": "2026-11-28",
  "sources": ["https://www.tampatower.org/programs/", "owner-intake:Q36-44"],
  "keywords": ["tuition", "matricula", "how much", "cuanto cuesta"],
  "content": "Plain-English facts the assistant may state…"
}
```

| Field | Rule |
|---|---|
| `status` | `owner_confirmed`, `conditional` (content must keep "may / subject to" wording), `external_verification_required` (outside party such as Step Up; re-check when handbooks change), `unknown` (no facts; refers to contact) |
| `publish` | Only `true` records are compiled into the Worker. Set `false` to pull a record instantly. |
| `last_reviewed` | Update whenever the owner re-approves the wording. |
| `sources` | An https URL or `owner-intake:<question range>`. |
| `keywords` | English **and** Spanish phrases visitors would type. Accents don't matter. |
| `content` | English, ≤1,600 characters. The model translates to Spanish itself. Any URL must be in `trusted_links`. |

**To change an answer:** edit the record's `content`, update `last_reviewed`, then run
`npm test`. The build fails on a bad status, a missing source, an untrusted link, or a
duplicate id.

**To review everything:** `npm run chatbot:review` writes `chatbot/knowledge-base.md`, a
readable copy of every record with its status. Send that to the owner. It is git-ignored
because the JSON is the source.

**Never add** prices, seat counts, addresses, teacher names or credentials, accreditation,
or scholarship approvals unless the owner has confirmed them in writing. Questions 58–161
of the owner intake were never answered, so those topics stay in `unconfirmed-details`
until they are.

**Re-check whenever Step Up For Students publishes new handbooks:**
`scholarship-provider-status`, `scholarship-guidance`, `scholarship-payments`,
`student-learning-plan`, `annual-assessments`, `scholarship-purchasing`, `pods-costs`.

The system prompt (`chatbot/system-prompt.md`) holds behavior rules, not facts. Change it
rarely, and run `npm test` afterwards. Tests check that the key rules are still there.

---

## Cost control

Workers AI pricing (checked 2026-11-28 at
https://developers.cloudflare.com/workers-ai/platform/pricing/; **re-check before launch**):

- **Free:** 10,000 neurons/day, reset at 00:00 UTC. On the Free plan, requests over that
  limit fail, and the widget shows the "not available, please contact us" message.
- **Paid (Workers Paid plan):** $0.011 per 1,000 neurons above the free allocation.
- **Llama 4 Scout:** 24,545 neurons per million input tokens, 77,273 per million output tokens.

A typical chat turn is about 1,500 input tokens (prompt + 4 records + history) and up to
300 output tokens, so about 60 neurons per message.

| Volume | Neurons/day | Free plan | Paid plan (beyond free) |
|---|---|---|---|
| 100 messages/day | ~6,000 | fits | $0 |
| 160 messages/day | ~10,000 | at the limit | $0 |
| 500 messages/day | ~30,000 | fails after ~160 | ~$0.22/day (~$7/month) |
| 2,000 messages/day | ~120,000 | fails after ~160 | ~$1.20/day (~$36/month) |

Built-in controls:

- `max_tokens: 350`, 500-character questions, and at most 6 history messages sent to the model.
- Only 4 knowledge records per request, not the whole knowledge base.
- Per-visitor limit of 8 messages a minute, and a site-wide ceiling of 40 model calls a
  minute (`CHAT_GLOBAL_LIMITER`), which is about $0.03/minute worst case on the paid plan.
- Credential, prompt-extraction and invalid requests are answered without calling the model.
- The `CHAT_ENABLED` kill switch.

Recommendations:

1. Launch on the **Free plan**. The 10,000-neuron/day cap is a hard budget. Upgrade only if
   real traffic needs it.
2. If you upgrade, set a **billing notification** (dashboard → *Manage Account → Billing →
   Notifications*) and review *Workers AI → Usage* weekly for the first month.
3. Optionally route calls through **AI Gateway** for per-day usage graphs and caching of
   repeated questions.
4. Free operation is not guaranteed. Cloudflare can change prices, models and allocations.

---

## Security and privacy

**Secrets:** none in the frontend or in git. The AI is reached through the server-side
`env.AI` binding (no API token). `TURNSTILE_SECRET_KEY` and `SESSION_SIGNING_KEY` are
Wrangler secrets. CI uses no secrets and has `contents: read` only. Deploy credentials stay
in Cloudflare's Git integration.

**Request hardening:**
- POST only
- same-origin `Origin` check
- `application/json` only
- 8 KB body cap, enforced while reading
- strict schema that rejects unknown fields and any `system` role
- control and bidi characters stripped
- per-visitor and global rate limits
- Turnstile verified on the server (siteverify), then an HMAC-signed 30-minute session.
  Nothing is stored server-side.

**Prompt injection:**
- The system prompt never leaves the server.
- Retrieved knowledge is fenced as data, and visitor text only ever goes in `user` messages.
- Obvious override or extraction attempts get a fixed refusal without calling the model.
- Replies containing the prompt's canary marker, or long verbatim prompt text, are replaced.
- The model has no tools: it can't browse, call APIs, read accounts or buy anything.

**Output:**
- HTML and Markdown are stripped on the server.
- Links outside `trusted_links` are replaced with the contact page.
- The widget renders with `textContent` only (never `innerHTML`), and only links to
  allowlisted hosts become clickable.

**Privacy (default: nothing kept):**
- Conversation history lives only in the visitor's browser memory. It is never written to
  localStorage, cookies or any database, and it disappears when the tab closes.
- The Worker logs only error types (e.g. "model call failed"), never message text, IPs or
  answers. `observability` is on for those error logs. Turn it off in `wrangler.jsonc` if
  you prefer.
- Messages that look like passwords, EMA logins, card numbers or SSNs are **not sent to the
  model**. The visitor is told not to share them, and the widget replaces the message on
  screen.
- The IP address (or session id) is used only as a transient rate-limit key. Cloudflare's
  rate limiter does not expose it to us.
- Messages are processed by Cloudflare Workers AI. Cloudflare states that Workers AI does
  not use customer data to train models. Verify the current terms before launch and
  mention Cloudflare in the site's privacy policy.
- The widget shows a notice: answers can be wrong, chats aren't saved, don't share personal
  info, and a link to the contact page.

**Children:** the assistant collects no personal data and directs personal or enrollment
questions to a parent or guardian.

---

## Launch checklist

- [ ] Owner reviews every record (`npm run chatbot:review`) and confirms or unpublishes it
- [ ] Owner confirms public positioning wording: the site says "Home Education Instructional
      Program", the intake says "curriculum and educational service provider". The `core`
      record currently uses both.
- [ ] Verify the Step Up For Students provider listing and categories in EMA; verify official URLs
- [ ] Verify licensing terms and Cloudflare Workers AI privacy terms; update the site privacy policy
- [ ] Confirm the deployment type (Worker vs Pages) and set `name` in `wrangler.jsonc`
- [ ] Create the Turnstile widget and secrets; set `REQUIRE_TURNSTILE` to `"true"`
- [ ] `npm test` passes; CI green on the pull request
- [ ] Staging deploy; `npm run chatbot:eval` against staging; read every answer in EN and ES
- [ ] Manual checks: phone/tablet/desktop layout, keyboard-only use, screen reader, retry, clear chat
- [ ] Confirm the model is still listed and the pricing above is current
- [ ] Owner approval, then merge to `main` (production deploy via the Git integration)
- [ ] After launch: watch Workers AI usage and errors for the first week
