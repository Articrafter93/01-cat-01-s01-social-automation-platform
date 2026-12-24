# Social Automation Platform

## What runs today
- `Next.js 16` is the whole product: pages, REST API, RBAC, approvals, audit trail and retries.
- Data goes through one service layer (`src/server/services`) with two backends:
  - **Demo store:** one private copy per visitor, kept in Upstash Redis with a 24-hour expiry, or in process memory without its credentials. This is what the live demo uses. A copy holds up to 25 publications and its last 200 events: past that, the oldest events go, from the timelines too.
  - **Supabase (PostgreSQL):** the `cat_01_s01` schema, through `supabase-js`. It takes over when its variables are present.
- Extraction, copywriting and publishing are simulated. No external API is called.

## What is designed, not connected
- `n8n` as the execution engine: `n8n/contracts` fixes the JSON envelope and result, and `n8n/workflows` describes the parent workflow and its stages.
- An API for n8n to report states back, with signed requests. It does not exist yet.

## Main components
- `Operational API`: creates tasks, manages states, approvals, retries and settings.
- `Editorial UI`: dashboard, new publication, approvals, history, observability and settings.
- `Security layer`: server-side role guards, source URL policy, reviewer taken from the session, audit trail.

## Source of truth
- Tables in `supabase/schema.sql`: `publication_tasks`, `source_assets`, `channel_drafts`, `approval_decisions`, `publish_attempts`, `execution_events`, `integration_bindings`, `prompt_templates`. The demo store keeps the same entities.
