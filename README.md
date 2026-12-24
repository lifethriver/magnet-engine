# The Magnet Engine

Your own personalized lead magnet. A prospect pastes one public link (their website, LinkedIn profile, YouTube channel or Instagram profile), and in under a minute they get a custom report written to them, with your button at the end.

You never edit code. Everything a prospect sees comes from one **settings block** that the Idea Generator writes for you and you paste into your admin page.

## What you need before you start

Create these free accounts first (about 15 minutes):

1. **Netlify** at netlify.com. This is where your magnet lives. The free plan is enough.
2. **GitHub** at github.com. Netlify uses it to keep a copy of your magnet's code. You'll never need to open it.
3. **Apify** at apify.com. It reads LinkedIn and Instagram profiles for you. The free plan includes $5 of credit every month.
4. **Anthropic** at console.anthropic.com. This is the Claude AI that writes each report. Add a small prepaid credit, such as $5.
5. Optional: a domain or subdomain you own, like `report.yourbusiness.com`.

## Step 1: Deploy (one click)

[![Deploy to Netlify](https://www.netlify.com/img/deploy/button.svg)](https://app.netlify.com/start/deploy?repository=https://github.com/lifethriver/magnet-engine)

Click the **Deploy to Netlify** button above (it's in your workshop course too). Netlify asks you to connect GitHub, then asks for three keys:

| Box Netlify shows | What to paste | Where to find it |
|---|---|---|
| `ANTHROPIC_API_KEY` | Your Claude key (starts with `sk-ant-`) | console.anthropic.com, then **API keys**, then **Create key** |
| `APIFY_TOKEN` | Your Apify token | console.apify.com, then **Settings**, then **API & Integrations** |
| `ADMIN_PASSWORD` | A password you make up, 12 or more characters | You choose it. Write it down. |

Click **Deploy**. After two or three minutes Netlify gives you an address like `https://your-magnet.netlify.app`. Open it and you'll see an "Almost there" page. That's correct: it just needs your settings.

Your keys stay in Netlify's private settings. They're never in the code and never shown to visitors.

## Step 2: Make your settings with the Idea Generator

Open `IDEA-GENERATOR.md` (it's in your workshop course too). Copy the prompt into Claude or ChatGPT and answer its questions. At the end it gives you a settings block, conversation scripts, and a build spec.

## Step 3: Paste your settings

1. Go to `https://your-magnet.netlify.app/admin`.
2. Sign in with your `ADMIN_PASSWORD`.
3. Paste the whole settings block into the box on the **Settings** tab.
4. Click **Check**. If it lists a problem, paste the message back into your Idea Generator chat and say "fix this".
5. Click **Save and go live**. Open your magnet's address and you'll see your page.

You can paste a new block any time. Reports you already sent keep their content.

## Step 4: Test it on 3 real prospects

On the **Build reports** tab, paste up to 10 prospect links (one per line) and click **Build reports**. Each takes about a minute. Open each one from the **Reports** tab and read it as if you were the prospect. If a section feels generic, make that section's `asks` more demanding in your settings (tell it to name specific videos, posts or pages), save, and click **Rebuild** on the report.

## What the report reads

The report starts from the one link you gave it, then follows what that page links to: the business website (free), a YouTube channel (free) and a public Instagram profile (under a cent), and it names any other profiles it saw (Facebook, TikTok, X). That's what makes a report specific to one person instead of generic. If a prospect's profile doesn't link their website or channel, open **Build reports**, expand **Point it at their website or YouTube channel**, and type them in; that build reads them too.

Every build also checks the links the prospect publishes on their profile, and whether their website loads with the secure "https" padlock. A link that goes nowhere, or a website browsers label "Not secure", becomes the first finding and the first step of the plan. Big social sites are never checked (they turn automated visitors away), and a site that only refuses robots is never reported as broken.

Doctors are always addressed as "Dr." plus their last name (from credentials like MD, DO, DDS, DMD or DC on the profile, or a title like surgeon, dermatologist or chiropractor), never by first name. Use `{name}` in `reportHeadline` to greet the reader, for example `"{name}, here's your Practice Reach Snapshot"`.

### Optional: what people see on Google

Add this to your settings to search Google for each prospect's business and show the first page as its own section, marked "You" or "Someone else," with a short note under it:

```yaml
google:
  enabled: true
  country: us
  title: "What people see when they search for you"
  intro: "Most people look a business up before they get in touch. Here's your first page."
  afterSection: 1   # shown after section 1; 0 puts it first
```

It searches the business whose name matches their website address (or the name the website gives itself), else their current role's company, else their full name. When you know better, type the exact phrase in **Google search** on the Build tab (for example the practice name and city). A result counts as theirs when it's on their website, names the whole business or their full name, or sits on a Facebook, Instagram, YouTube, TikTok, X or LinkedIn page under one of their own handles: the name their website address spells, their LinkedIn handle, or a channel they link to, even with a town added (`@brightlaneaestheticsriverton` counts for brightlaneaesthetics.com). It costs under 1 cent per report on Apify and adds up to a minute. Read that section before you send a report. When none of the results are theirs even though their website loads, the search provider most likely returned an unrelated page, so the section is left out of that report and the **Reports** tab tells you; build it again with a more exact phrase.

Your button box can carry a quieter second step for readers who aren't ready for the first one (a free guide, your newsletter): add `secondaryText`, `secondaryButtonText` and `secondaryUrl` under `cta:` in your settings.

### How each report is read, and reading events for your CRM

The **Reports** tab shows, for each report: how many times it was opened and when last, minutes of active reading (the tab visible and someone on it), the furthest section reached, whether your key section and the button box came into view, how many browsers opened it, and clicks on either button. Only real reads count. An open counts after the report has been on screen for 5 seconds with someone on it, so email scanners that follow the link don't count, and nothing is recorded from your own browser: any browser that signed in to `/admin` or opened a report with `?preview=1` (the **Preview** button) is yours. No IP address is stored; a browser is a random id kept in that browser.

To send the important moments to your CRM, add a webhook and give each report the reader's email (the email box on the Build tab, or the opt-in form in public mode):

```yaml
tracking:
  readingWebhookUrl: "https://services.leadconnectorhq.com/hooks/..."   # your inbound webhook
  engagedSeconds: 120   # "engaged" after this much active reading...
  keySection: 5         # ...or when this section comes into view (default: the first "steps" section)
```

Five events, each sent at most once per report: `opened` (first real open), `engaged` (the reading time or the key section, whichever comes first), `returned` (a new open at least 30 minutes after the first), `second_device` (a second browser opened it: forwarded, or the same person in another app or device) and `cta_click` (either button; `button` says which). Each is one JSON POST with `event`, `email`, `name`, `report_id`, `report_url`, `occurred_at`, `active_seconds`, `last_section`, `opens`, `devices`, `button` and `source`. Reports without an email are still tracked on the Reports tab; they just send nothing. Events are decided when they happen, so adding a webhook later doesn't replay old reads.

## The four ways to use your magnet

1. **Sent links (the main way).** Build a report ahead of time on the **Build reports** tab, check it, then send the link in your DM or email. The prospect sees a finished report with no forms. You can add three kinds of notes, up to 3 of each: **what they told you** (their own words; the report may say "you mentioned..."), **what you noticed** (your own findings about their page; the report tells them as its own finding, "When we looked at your booking page..."), and **context for the writer** (shapes the advice, never appears). None of the notes are ever sent to the prospect's browser.
2. **Pre-filled links.** On the **Pre-filled links** tab, paste prospect links to get links to your magnet with their page already filled in. Nothing is built or spent until they open it and click your button. These links also skip the email opt-in.
3. **Live page.** Share `your-magnet.netlify.app` (or add `?url=` with their link). Anyone can paste their own link and watch their report build.
4. **Public mode.** Set `publicMode: optIn: true` in your settings to ask for first name and email before the report. Each lead appears on the **Leads** tab and, if you add `crmWebhookUrl`, is sent to your CRM (GoHighLevel inbound webhook, Zapier, Make, or Kit and Beehiiv through Zapier). The webhook receives `firstName`, `email`, `magnet`, `sourceUrl`, `reportUrl` and `createdAt`.

## Protecting your credits

Every public report costs you a few cents, so the engine limits strangers:

- `limits: dailyReports` is the most public reports per day across everyone (default 20). After that, visitors see "come back tomorrow." Reports you build in the admin page don't count against it.
- `limits: perVisitorPerDay` is the most reports one visitor can start per day (default 3), and nobody can start more than 2 in 10 minutes.
- If someone asks for the same link twice in a week, they get the same report again at no cost.

## What each report costs (measured 2026-11-06)

These were real runs on the engine, on Apify's Free plan and Claude Sonnet 5.5 (`claude-sonnet-5-5`).

| Source | Apify | Claude | Total per report | Build time |
|---|---|---|---|---|
| Website | $0 (read directly) | about $0.02 | **about $0.02** | 11 seconds |
| YouTube channel | $0 (read directly) | $0.020 to $0.024 | **about $0.02** | 14 seconds |
| LinkedIn profile + 5 posts | $0.014 | about $0.02 | **about $0.035** | 16 to 18 seconds |
| Instagram profile (public only) | $0.0026 | about $0.017 | **about $0.02** | 16 seconds |
| Google search (optional add-on, 2026-12-23) | under $0.01 | | **adds under $0.01** | adds up to a minute |

A full Practice Reach Snapshot (LinkedIn + 5 posts, website, YouTube, Google search, 6 sections) measured $0.08 in total and 83 to 107 seconds on 2026-12-23.

LinkedIn and Instagram are "paid sources": Apify charges per profile ($0.004 for a LinkedIn profile plus $0.002 per post read, $0.0026 per Instagram profile). Apify's free $5 monthly credit covers roughly 350 LinkedIn reports or 1,900 Instagram reports. Reading more LinkedIn posts (`linkedinPosts`, up to 30) raises the cost by $0.002 each. Website and YouTube reads are free.

Your admin page shows the actual cost of every report on the **Reports** tab.

## Connect your own domain

1. In Netlify, open your site, then **Domain management**, then **Add a domain**.
2. Type your domain or subdomain (for example `report.yourbusiness.com`) and follow the steps.
3. Netlify shows you the exact DNS record to add where you bought your domain (for a subdomain, it's usually a CNAME record pointing to `your-magnet.netlify.app`).
4. Netlify adds the secure padlock (HTTPS) for you, usually within an hour.

## Changing a key later

In Netlify, open your site, then **Site configuration**, then **Environment variables**. Edit the key, then go to **Deploys** and click **Trigger deploy** so the change takes effect. Pre-filled links you already sent keep working.

## If something goes wrong

- **The admin page says a key is missing.** Add it under Environment variables (above) and redeploy.
- **A report says "Apify is out of credit" or "Anthropic is out of credit."** Add credit in that account. Nothing else needs to change.
- **"That account is private."** Instagram reports only work on public accounts.
- **"We couldn't find enough public information."** The link was wrong or the page was empty. Check the link and try again.
- **A report never finishes.** After 8 minutes it's marked failed. Click **Rebuild** on the Reports tab.

## Rules the engine follows (so you don't have to)

- Every report is written to the reader ("you"), and every finding says what it means for them.
- It never explains how it was made, never mentions AI, data or "what we couldn't see," and never adds a methodology section.
- If there isn't much to read, the report is shorter but still specific. It never pads with generic advice.
- Your headline, section titles, intros, closing and button text appear exactly as you wrote them.
- Only read public professional, business or creator pages. Never run a private person's personal account through the tool. A human sends every message.

---

## For whoever maintains this template

Plain Next.js 16 (App Router) on Netlify through the OpenNext adapter (zero config). Dependencies: `next`, `react`, `react-dom`, `zod`, `yaml`, `@netlify/blobs`.

- **Storage:** Netlify Blobs store `magnet-engine` (strong consistency). Keys: `settings/current`, `secret/signing`, `report/<id>`, `engagement/<id>` (reading record, deleted with its report), `lead/<id>`, `url/<hash>`, `count/...`. Off Netlify, `npm run dev` uses a git-ignored `.data/` folder; a production build off Netlify refuses to start storage unless `MAGNET_LOCAL_STORE=1`.
- **Jobs:** `/api/reports` and the admin build route create a record and call the background function `netlify/functions/build-report-background.mts` (15 minute limit; ordinary Netlify functions stop at 60 seconds), signed with the site's signing secret. Off Netlify the job runs in `next/after`. A lease token stops two workers spending credits on one report.
- **Secrets and limits:** `secret/signing` is a random 32-byte key the site creates on first use (`onlyIfNew`) and uses for pre-filled link signatures, job signatures and hashed visitor IPs; nothing is derived from `ADMIN_PASSWORD` (minimum 12 characters). Visitor limits key IPv6 by /64. Opt-ins have their own limit (3 per 10 minutes, 10 per day per visitor), taken before a lead is saved or sent. Admin sign-in allows 10 wrong passwords per visitor and 50 site-wide per 15 minutes.
- **Cleanup:** `netlify/functions/cleanup.mts` runs daily and deletes reports and leads older than `keepReportsDays`, plus old counters.
- **Sources:** `src/lib/sources/`. Website (`safe-fetch.ts`: http/https only, default ports, the name is resolved once, every address is checked against a `node:net` BlockList of private, loopback, link-local, CGNAT, multicast, reserved, NAT64, 6to4, Teredo and IPv4-mapped ranges, and the connection is pinned to the checked address with a custom `lookup`, on every redirect hop; HTML is stripped in one linear pass), YouTube (Videos page; the public `feeds/videos.xml` feed is used when it answers, and it returned 404 on 2026-11-06), LinkedIn (`harvestapi~linkedin-profile-scraper` + `harvestapi~linkedin-profile-posts`), Instagram (`apify~instagram-profile-scraper`, read 4 of 4 public business accounts in testing, 5 to 19 seconds).
- **Checks and search (2026-12-23):** `src/lib/sources/links.ts` (dead links and http-only sites, free; only DNS failures, 404/410 and two non-answers count), `src/lib/sources/google.ts` (`apify~google-search-scraper`, ported from the Shortlist Report with its strict "theirs" matching; `pickBusiness` chooses what to search; a read with 0 theirs while their site loads is marked `unreliable` and hidden), `src/lib/address.ts` ("Dr. <Last>" decided in code). Admin build and rebuild accept `notes`, `observed`, `internal` (lists, up to 3 each), `website`, `youtube` and `searchFor`; on rebuild each one given replaces the stored value and omitted keeps it.
- **Google, own social pages (2026-12-24):** `src/lib/sources/google.ts` `ownHandles()` collects squashed handles (website address, LinkedIn `/in/` slug, linked channels; 6+ characters) and `socialHandle()` reads the account from a social result's address; a result on a social host counts when its account or an `@handle` in its title equals one of those, or starts with one of 8+ characters. The searched name's leading words that spell a handle also count as the business name. `index.ts` passes the channels known before the search.
- **Reading (2026-12-23):** browser side in `src/components/CtaButton.tsx` (`ReadingTracker`) and `src/lib/reading-client.ts` (ids, owner-browser flag); `POST /api/r/<id>/<key>` takes `{event:"beat"}` and `{event:"click"}` (still accepts the old `{event:"cta"}`), drops scanner user agents, and `src/lib/engagement.ts` folds them in and claims due events in one optimistic-locked write so none is sent twice; `src/lib/reading-webhook.ts` posts them through `safeFetch`. Admin build and rebuild also accept `email` (one link only). Port of the Shortlist Report's engagement tracking, kept in Blobs instead of Postgres.
- **AI:** `src/lib/ai.ts`, raw HTTP to `/v1/messages` with `anthropic-version: 2026-10-21`, a JSON schema in `output_config.format`, effort `medium`, and server-side refusal fallback on Sonnet/Opus. A sentence filter removes anything that describes the process. Override the model with the optional `AI_MODEL` env var.
- **Settings:** `src/lib/settings.ts` (zod, strict, friendly errors). `npm run check-settings -- examples/*.yaml` validates blocks; a unit test keeps the three blocks in `IDEA-GENERATOR.md` and `examples/` valid and identical.
- **Deploy button:** the public template repo is https://github.com/lifethriver/magnet-engine. The button URL is `https://app.netlify.com/start/deploy?repository=https://github.com/lifethriver/magnet-engine`; `netlify.toml` `[template.environment]` makes Netlify ask for the three keys (each value is the hint label shown next to the box, never a default).

```
npm install
cp .env.example .env.local   # fill in your own keys
npm run dev                  # http://localhost:3000, admin at /admin
npm test && npm run typecheck && npm run lint && npm run build
```
