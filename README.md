# Social Automation Platform

An editorial orchestration system that manages the full lifecycle of a publication: from draft creation through approval, execution and event traceability. Built for content teams that need role-based access control, an auditable history and idempotency on publishing retries.

**Live demo:** https://social-automation-platform.vercel.app. Pick a role and you are in: no account and no password. Quillstone Media, the publisher in the demo, is a fictional company, and all the data is sandbox data.

## The problem it solves

Content teams operating across multiple channels (social networks, newsletters, blogs) need a centralized control point before running external publications. Without it, you get duplicates, lost approvals and no traceability of who did what and when.

This platform acts as the editorial orchestration layer: it receives the tasks, applies the approval flow and records every state transition before delegating execution to the external engine. In this demo, the execution layer is simulated: nothing is downloaded, no AI model is called and nothing is posted. In production it would connect to n8n (or another orchestrator) via webhook.

## Stack

| Layer | Technology | Rationale |
|---|---|---|
| Frontend + API | Next.js 16 (App Router) | Server-rendered pages and REST route handlers in one deployable app |
| Auth + sessions | Auth.js v5 | Native Next.js integration; extensible to OAuth providers |
| Database | Supabase (PostgreSQL), not connected in the demo | A second backend behind the same services, tested against a fake client. It has its own schema, `cat_01_s01`, and needs a real sign-in provider first |
| Demo persistence | Upstash Redis | Keeps each visitor's copy between serverless requests and deletes it after 24 hours |
| Orchestration | n8n (interface defined) | Separation between the editorial logic (this app) and external execution, which the demo simulates |
| Styling | Tailwind CSS + shadcn/ui | A coherent design system without CSS-in-JS overhead |
| Error tracking | Better Stack Errors, through the Sentry SDK | Errors only. Request bodies, cookies, queries, identifiers and every header except `user-agent` are removed before sending, and addresses, emails, ids and long numbers are masked in the messages |
| Tests | Vitest | Coverage of every API route and page by role, the demo access, visitor isolation, editorial transitions, idempotency, the retry rule, the URL policy and critical business rules |

## Notable technical decisions

**Server-side RBAC** — `src/proxy.ts` is a coarse gate: a request without a session cookie gets a `307` to `/login` (pages) or a `401` (API). The security boundary is in the server guards (`src/server/auth/guard.ts`): an API handler answers `403` to an insufficient role, and a page sends the user back to the dashboard with an access-denied notice. The route-to-role map lives in `src/server/auth/policy.ts`, and the guards, the menu and the buttons all read it, so the interface never offers what the server would refuse.

**One private copy per visitor** — the proxy gives each browser a random id in an `httpOnly` cookie, unrelated to the demo role. Every request loads that visitor's copy, changes it and writes it back with a 24-hour expiry, only if nobody else wrote in between (`src/server/repositories/persistence.ts`): two approvals in a row both count. No collection is shared between visitors, even inside the same serverless instance. Switching roles keeps the same copy, so you can approve as Approver what you created as Editor.

**Limits that fit a public demo** — the free Redis plan has a monthly quota, so requests and new copies are counted per network address (`src/server/demo/rate-limit.ts`). The counters live in the memory of each serverless instance: they stop a loop from one address, and the real limit grows with the number of instances. A distributed attack belongs to the hosting platform's firewall.

**One rule for editorial transitions** — `src/lib/publication-transitions.ts` says which status accepts each decision. Both stores answer `409` to anything else, so a published piece cannot go back to review.

**Per-channel, per-revision idempotency** — each publish attempt carries a key derived from the source and the approved draft: the SHA-256 of `normalizedUrl:canonicalDate:channel:accountId:approvedRevision` (`src/lib/publishing/idempotency.ts`). A retry requeues the attempt with the same key, and never one that already went out. In production, the execution layer has to refuse a key it already used. The key takes the revision into account, so an edited draft gets a new one and a retry never publishes the old text.

**A rejection leads to a new text** — the editor changes the draft of one channel, only while the publication is a draft and only over the revision they opened: if another tab saved first, the API answers `409`. The new text is a new revision, clears any earlier decision about that channel and leaves an event with who and which channel, never the text. A decision made in the app carries the revisions the approver had on screen, so it cannot cover a text that changed since. A draft a person changed is labeled *Edited* instead of *Simulated*.

**Non-forgeable reviewer identity** — the reviewer is derived from the server-authenticated session (`src/server/auth/reviewer.ts`), not from the client body, and stored with each approval decision. Every state transition is recorded as an event with its stage, status, time and who made it.

**Simulated drafts, labeled as such** — in the demo, creating a publication writes one deterministic draft per channel from the URL text and the form (`src/lib/simulated-drafts.ts`). The interface and the timeline say they are simulated, and the cost stays at zero.

**Self-contained fallback** — when the Supabase variables are not present, the services switch to the `demo-store`, kept in Upstash Redis when its credentials exist and in process memory otherwise. The full flow is demonstrable without external infrastructure.

## Quick start

Create a `.env.local` file with two variables. The optional ones are in `docs/operations/deployment-checklist.md`.

- `AUTH_SECRET`: any long random string. It signs the demo session.
- `NEXT_PUBLIC_DEMO_AUTH=enabled`: turns the demo access on.

Then:

```bash
npm install
npm run dev
```

Open `http://localhost:3000` and pick a role. Without the second variable the demo access is off and nobody gets in. It also stays off when the data comes from Supabase, so the one-click access never reaches real data.

## Demo roles

| Role | Signs decisions as | Can do |
|---|---|---|
| Editor | `editor@example.com` | Create publications, edit their drafts and request approval |
| Approver | `approver@example.com` | Everything above, plus approve, reject, retry and observability |
| Admin | `admin@example.com` | Everything above, plus viewing the connections and editing the content templates |

One click on the login page enters the role. **Switch role or sign out** in the sidebar takes you back to choose another.

## Main flow

1. **Editor** creates a publication and requests approval
2. **Approver** reviews it from their inbox and approves it, or rejects it with a reason for the editor, who changes the text and sends it again
3. The transition is recorded in the publication's timeline with stage, status and timestamp, and the reviewer, taken from the session, is stored with the approval decision
4. **Admin** edits the content templates (blocked for other roles), and each edit is recorded with who made it
5. **Approver** retries a failed or partially published publication: only the channels whose current draft passed the editorial gate and did not go out return to the queue, each with its idempotency key

The seeded publication *Planning an editorial calendar that survives a failed channel* is ready to retry. The simulated execution layer never publishes queued channels, so after your retry it stays in *processing* and the Retry button explains why it is disabled. Other visitors have their own copy, with the retry still available.

## Project structure

```
src/
├── app/                  # Routes and pages (App Router)
│   ├── (app)/            # Session-protected routes
│   └── api/              # REST endpoints
├── components/           # Shared UI
├── lib/                  # Domain logic and schemas
│   └── publishing/       # Idempotency and publishing rules
└── server/
    ├── auth/             # RBAC, role policy, available actions, reviewer identity
    ├── demo/             # Visitor id and request limits
    ├── repositories/     # Demo store: seed and per-visitor persistence
    └── services/         # Use cases, on Supabase or on the demo store
```

## Tests

```bash
npm run test
```

220 tests covering the demo access, every API route and every protected page called by each role, the isolation between concurrent visitors and between two actions of the same one, the request limits, what an error report may carry, even when the database client fails, a save whose answer is lost, a store that stops answering, where the login sends you back, the editorial transitions, the draft edits (revisions, crossed edits and decisions on a text that changed), the simulated drafts, the retry rule (editorial gate, idempotency, concurrent retries and rollback), the seeded demo data, the source URL policy (SSRF blocking), the template edits, schema validation and editorial-flow business rules. A separate suite, `npm run test:redis`, runs the save script against a real Redis in CI.
