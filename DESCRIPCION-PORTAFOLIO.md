# PORTFOLIO DESCRIPTION

**Project:** Social Automation Platform
**Status:** Final approval in force (2026-12-24)
**Category:** Operational Automations
**Version:** commit `33fe4e0`
**Public URL:** https://social-automation-platform.vercel.app
**Repository:** https://github.com/Articrafter93/01-cat-01-s01-social-automation-platform

## Executive summary
An editorial control center for a team that publishes on several social networks. One source URL becomes a draft for each channel, and the publication waits until an Approver or the Admin accepts it. Decisions, edits and retries are recorded in a timeline with who did them and when.

## Purpose and goals
Show that a multi-channel publishing automation can be reviewed and traced before anything goes out: separate roles, reviews tied to the text the reviewer had on screen, and retries that leave the channels already published alone.

## What it can do
- Create a publication from a URL, with one simulated draft for each chosen channel: LinkedIn, Facebook, Instagram, X or Threads.
- Request approval, then approve it or reject it with a reason. After a rejection, the editor changes one channel at a time. Each new text is a new revision, and the publication needs approval again.
- Retry a publication that went out only in part. The published channels stay as they are, and the failed one goes back to the queue with the same key. The demo stops there: it does not process the queue.
- Open the timeline of each publication, with the date, cost and latency of its steps. Approvers and the Admin also get average latency and total cost by stage, and the events of all publications in one list.
- Try all of it on a private copy of the data, deleted 24 hours after the last change.

## Architecture and framework
Next.js 16 (App Router) serves the pages and the REST API. The server checks the role on every protected page and API route, from one route-to-role map that the interface also reads.

Each visitor's copy lives in Upstash Redis. A write only goes through if nobody else wrote in between. When two actions cross, the second one is applied to the newer copy, or refused if it no longer fits. Supabase (PostgreSQL) is a second backend behind the same services, tested against a fake client. The demo does not use it.

Each publish attempt carries a key made from the source, the channel and the approved revision. It is there for the system that will publish: that system has to refuse a key it already used.

## Tools involved
- **Next.js 16, React 19 and TypeScript**, with Tailwind CSS, Auth.js v5 (beta) and Zod.
- **Upstash Redis**, free plan with a monthly quota: the visitors' copies.
- **Better Stack**, free plan: error tracking through the Sentry SDK, and an uptime check every three minutes.
- **Vitest and GitHub Actions:** 220 tests, and five more against a real Redis, on every pull request.
- **Vercel**, free plan: hosting.

## Integrations and external services
Live: Upstash Redis, Better Stack and Vercel. Simulated: downloading the source, writing with AI and publishing. No social account is connected and nothing is posted. The n8n side is a set of contracts and workflow definitions, not connected.

## Evidence of final approval
- Final approval issued on 2026-12-24, for commit `33fe4e0`.
- The live deployment of that commit is READY, and the author reviewed the main flow on the live URL and approved it.
- On that commit, the 220 tests and the five against a real Redis pass in CI.
- Going back to the previous deployment, which runs the same app, was rehearsed, and a visitor's changes were still there.

## Guide for recruiter or client
Open the public URL and pick a role: no account and no password. Enter as Editor, create a publication and request approval. Switch to Approver and reject it with a reason. Go back as Editor, change one draft and send it again, then approve it as Approver. Reload the page: the timeline shows who created, rejected, changed and approved it. As Editor, open `/settings` to see the refusal. Quillstone Media is a fictional company, and all the data is sandbox data.
