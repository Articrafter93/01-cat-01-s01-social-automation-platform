# PORTFOLIO DESCRIPTION

**Project:** Social Automation Platform
**Category:** Operational Automations
**Public URL:** https://social-automation-platform.vercel.app
**Repository:** https://github.com/Articrafter93/01-cat-01-s01-social-automation-platform

## Executive summary
An editorial control center for social publishing. A source URL (article or YouTube) becomes one draft per channel, and the drafts move through an approval gate, a timeline that names who did what, and retries that never post twice. In the demo, extraction, copywriting and publishing are simulated and labeled as such.

## Purpose and goals
Show that a "post everything everywhere" automation can be **safe and reviewable**: editorial control before anything goes out, role separation, a full audit trail, and no duplicate posts across channels.

## What it can do
- Create a publication and get simulated drafts for LinkedIn, Facebook, Instagram, X and Threads.
- Request approval, approve and reject by role, with every decision in the timeline.
- Change the text of a rejected draft and send it again, as a new revision.
- Retry only the channel that failed, keeping its idempotency key.
- See what happened on each channel, and when.
- Show each role only what it can do, and explain why when a page is off limits.
- Give every visitor a private copy of the data, deleted 24 hours after the last change.

## Architecture and framework
Next.js 16 (App Router) with server-side role guards on every page and route handler; the proxy is only a first filter. Auth.js handles the one-click demo sessions, checked against a closed list and off unless a switch is on. Each visitor's copy lives in **Upstash Redis** and is written only if nobody changed it since it was read. A Supabase path exists in code and is tested against a fake client; it is not connected. Source URLs go through a policy that blocks private addresses, and the demo never downloads them.

## Tools involved
- **Vercel** (hosting/deploy) — free, with no time limit (Hobby plan).
- **Upstash Redis** (each visitor's copy) — free, with limits (1 database, 500K commands a month and about 250 MB, shared with other demos by key prefix).
- **Better Stack** (uptime monitor and error tracking) — free plan.
- **Auth.js / NextAuth** (demo sessions) — no external cost.
- Libraries: Next.js, TypeScript, Tailwind CSS, Zod, Sentry SDK, Vitest.

## Integrations and external services
No social network, AI model or n8n instance is connected. n8n is designed as the execution engine: `n8n/` holds the JSON contracts and the description of each workflow.

## Guide for recruiter or client
Open the public URL and pick a role: no account and no password. Enter as Editor, create a publication and request approval. Switch to Approver and reject it with a reason. Back as Editor, change a draft and send it again; then approve it and look at the timeline. Then open the publication with a failed channel and retry it. Quillstone Media, the publisher in the demo, is a fictional company, and all the data is sandbox data.
