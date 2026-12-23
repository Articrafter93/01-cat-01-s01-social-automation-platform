-- Only this project's schema: the reset below must never reach a table of another one.
set search_path to cat_01_s01;

truncate table execution_events, publish_attempts, approval_decisions, channel_drafts, source_assets, publication_tasks, integration_bindings, prompt_templates restart identity cascade;

with task_one as (
  insert into publication_tasks (
    correlation_id,
    source_url,
    normalized_url,
    source_type,
    title,
    status,
    brand,
    locale,
    tone,
    use_ai_image,
    requested_channels,
    total_estimated_cost_usd,
    total_latency_ms,
    retry_count,
    last_run_stage,
    created_at,
    updated_at
  )
  values (
    'corr_20260409_001',
    'https://example.com/insights/enterprise-social-ai',
    'https://example.com/insights/enterprise-social-ai',
    'article',
    'How enterprise editorial teams can automate social publishing safely',
    'needs_approval',
    'Quillstone Media',
    'en-US',
    'Clear executive',
    true,
    array['linkedin', 'facebook', 'instagram', 'x'],
    1.93,
    6069,
    0,
    'editorial-gate',
    now() - interval '180 minutes',
    now() - interval '8 minutes'
  )
  returning id
),
task_two as (
  insert into publication_tasks (
    correlation_id,
    source_url,
    normalized_url,
    source_type,
    title,
    status,
    brand,
    locale,
    tone,
    use_ai_image,
    requested_channels,
    total_estimated_cost_usd,
    total_latency_ms,
    retry_count,
    last_run_stage,
    created_at,
    updated_at
  )
  values (
    'corr_20260409_002',
    'https://video.example.com/watch/automation-governance',
    'https://video.example.com/watch/automation-governance',
    'youtube',
    'Automation governance for multi-channel marketing',
    'published',
    'Quillstone Media',
    'en-US',
    'Analytical premium',
    false,
    array['linkedin', 'facebook', 'instagram'],
    0.18,
    11061,
    0,
    'publish-channel',
    now() - interval '480 minutes',
    now() - interval '90 minutes'
  )
  returning id
)
insert into source_assets (task_id, source_type, normalized_url, canonical_date, title, author, summary, transcript_status, extraction_status)
select task_one.id, 'article', 'https://example.com/insights/enterprise-social-ai', date '2026-04-09', 'How enterprise editorial teams can automate social publishing safely', 'Editorial Ops Weekly', 'A framework for editorial automation with approvals, observability and idempotent publishing.', 'not_required', 'ok'
from task_one
union all
select task_two.id, 'youtube', 'https://video.example.com/watch/automation-governance', date '2026-04-08', 'Automation governance for multi-channel marketing', null, null, 'available', 'ok'
from task_two;

with task_one as (
  select id from publication_tasks where correlation_id = 'corr_20260409_001'
)
insert into channel_drafts (task_id, channel, headline, body, character_count, requires_approval, approved_revision, validation_warnings, image_prompt)
select task_one.id, 'linkedin', 'Nothing goes out until someone approves it', 'Every post waits at one approval gate. Only then does it publish, channel by channel, and each step leaves a trace.', 0, true, 2, array[]::text[], 'Editorial control room with teal accents and premium publishing dashboard.'
from task_one
union all
select task_one.id, 'facebook', 'First the approval, then the post', 'A person signs off every post before it goes out. After that, each channel publishes once, with a record and no duplicates.', 0, true, 2, array[]::text[], null
from task_one
union all
select task_one.id, 'instagram', 'A serious editorial system', 'Modular automation, upfront approval and real observability for every publication.', 0, true, 1, array['Add extended caption and curated hashtags.'], null
from task_one
union all
select task_one.id, 'x', 'Control first, then speed', 'Automate the publishing, not the judgment: one approval gate, one timeline, zero duplicate posts.', 0, false, 1, array[]::text[], null
from task_one;

with task_two as (
  select id from publication_tasks where correlation_id = 'corr_20260409_002'
)
insert into channel_drafts (task_id, channel, headline, body, character_count, requires_approval, approved_revision, validation_warnings, image_prompt)
select task_two.id, 'linkedin', 'Who owns the automation when it is wrong?', 'Governance is the part of marketing automation nobody demos. Name an owner, a gate and a rollback before you scale.', 0, true, 1, array[]::text[], null
from task_two
union all
select task_two.id, 'facebook', 'Three rules before you automate a channel', 'One owner per channel, one approval per post, one place to see what went out. Everything else can wait.', 0, true, 1, array[]::text[], null
from task_two
union all
select task_two.id, 'instagram', 'Governance, in one carousel', 'Owner. Gate. Log. Three slides your team can apply this week, whatever tools you use.', 0, true, 1, array[]::text[], null
from task_two;

with task_one as (
  select id from publication_tasks where correlation_id = 'corr_20260409_001'
),
task_two as (
  select id from publication_tasks where correlation_id = 'corr_20260409_002'
)
insert into approval_decisions (task_id, channel, status, reviewer_name, reviewed_at, note)
select task_one.id, channel, 'pending', null, null::timestamptz, null
from task_one, unnest(array['linkedin', 'facebook', 'instagram']) as channel
union all
select task_two.id, channel, 'approved', 'approver@example.com', now() - interval '120 minutes', null
from task_two, unnest(array['linkedin', 'facebook', 'instagram']) as channel;

with task_two as (
  select id from publication_tasks where correlation_id = 'corr_20260409_002'
)
insert into publish_attempts (task_id, channel, account_id, idempotency_key, status, published_at, external_post_id)
select task_two.id, 'linkedin', 'linkedin-main', 'be131e8b61f551154c350858305e5c1b8b5664b89a250eff425facbfd69a2f1c', 'published', now() - interval '90 minutes', 'li_778899'
from task_two
union all
select task_two.id, 'facebook', 'facebook-main', 'e38f2b6844bffa4b5af03673138886ab8861ed615cf3c53a15ff4e01b21ef425', 'published', now() - interval '90 minutes', 'fb_778900'
from task_two
union all
select task_two.id, 'instagram', 'instagram-main', '406fca3fa139cdcb08fc33bc6c4b133dd3861de496ef54e7af904d01cdcdcc75', 'published', now() - interval '90 minutes', 'ig_778901'
from task_two;

with task_one as (
  select id from publication_tasks where correlation_id = 'corr_20260409_001'
),
task_two as (
  select id from publication_tasks where correlation_id = 'corr_20260409_002'
)
insert into execution_events (task_id, stage, status, message, latency_ms, estimated_cost_usd, created_at)
select task_one.id, 'ingest', 'ok', 'Created by editor@example.com from the panel.', 14, 0, now() - interval '180 minutes'
from task_one
union all
select task_one.id, 'fetch-source', 'ok', 'Source fetched and validated against the scrape allowlist.', 741, 0, now() - interval '179 minutes'
from task_one
union all
select task_one.id, 'extract-article', 'ok', 'Readable article extracted from the page.', 1244, 0.02, now() - interval '178 minutes'
from task_one
union all
select task_one.id, 'generate-social-copy', 'ok', 'Drafts generated for 4 channels.', 4020, 1.91, now() - interval '176 minutes'
from task_one
union all
select task_one.id, 'request-approval', 'needs_approval', 'Approval requested by editor@example.com.', 9, 0, now() - interval '150 minutes'
from task_one
union all
select task_one.id, 'reject', 'ok', 'Rejected by approver@example.com. LinkedIn and Facebook read like an ad. Lead with the approval gate.', 11, 0, now() - interval '70 minutes'
from task_one
union all
select task_one.id, 'edit-draft', 'ok', 'LinkedIn draft edited by editor@example.com. It is now revision 2.', 10, 0, now() - interval '24 minutes'
from task_one
union all
select task_one.id, 'edit-draft', 'ok', 'Facebook draft edited by editor@example.com. It is now revision 2.', 12, 0, now() - interval '17 minutes'
from task_one
union all
select task_one.id, 'request-approval', 'needs_approval', 'Approval requested by editor@example.com.', 8, 0, now() - interval '8 minutes'
from task_one
union all
select task_two.id, 'ingest', 'ok', 'Created by editor@example.com from the panel.', 13, 0, now() - interval '480 minutes'
from task_two
union all
select task_two.id, 'fetch-source', 'ok', 'Source fetched and validated against the scrape allowlist.', 689, 0, now() - interval '479 minutes'
from task_two
union all
select task_two.id, 'extract-youtube', 'ok', 'Transcript read from the video.', 1530, 0, now() - interval '478 minutes'
from task_two
union all
select task_two.id, 'generate-social-copy', 'ok', 'Drafts generated for 3 channels.', 3260, 0.18, now() - interval '475 minutes'
from task_two
union all
select task_two.id, 'request-approval', 'needs_approval', 'Approval requested by editor@example.com.', 9, 0, now() - interval '210 minutes'
from task_two
union all
select task_two.id, 'approve', 'ok', 'Approved by approver@example.com.', 240, 0, now() - interval '120 minutes'
from task_two
union all
select task_two.id, 'publish-channel', 'ok', 'LinkedIn, Facebook and Instagram published successfully.', 5320, 0, now() - interval '90 minutes'
from task_two;

-- A partially published task that the Retry button can act on: LinkedIn went out, Facebook failed
-- with a temporary error, and both channels are approved. The idempotency keys are the ones the app
-- computes (src/lib/publishing/idempotency.ts: sha256 of normalized_url:canonical_date:channel:
-- account_id:approved_revision), so a retry requeues the failed attempt instead of creating another.
-- tests/domain/seed-retry.test.ts recomputes them.
with task_three as (
  insert into publication_tasks (
    correlation_id,
    source_url,
    normalized_url,
    source_type,
    title,
    status,
    brand,
    locale,
    tone,
    use_ai_image,
    requested_channels,
    total_estimated_cost_usd,
    total_latency_ms,
    retry_count,
    last_run_stage,
    created_at,
    updated_at
  )
  values (
    'corr_20260410_003',
    'https://example.com/insights/retry-ready-editorial-calendar',
    'https://example.com/insights/retry-ready-editorial-calendar',
    'article',
    'Planning an editorial calendar that survives a failed channel',
    'partially_published',
    'Quillstone Media',
    'en-US',
    'Clear executive',
    false,
    array['linkedin', 'facebook'],
    0.12,
    9172,
    0,
    'publish-channel',
    now() - interval '300 minutes',
    now() - interval '45 minutes'
  )
  returning id
),
asset_three as (
  insert into source_assets (task_id, source_type, normalized_url, canonical_date, title, author, summary, transcript_status, extraction_status)
  select task_three.id, 'article', 'https://example.com/insights/retry-ready-editorial-calendar', date '2026-04-10', 'Planning an editorial calendar that survives a failed channel', 'Editorial Ops Weekly', 'How to keep a multi-channel calendar on track when one network fails, without publishing twice.', 'not_required', 'ok'
  from task_three
),
drafts_three as (
  insert into channel_drafts (task_id, channel, headline, body, character_count, requires_approval, approved_revision, validation_warnings, image_prompt)
  select task_three.id, 'linkedin', 'A calendar that bends instead of breaking', 'When one network fails, the rest of the plan should still ship, and the retry should never post twice.', 112, true, 1, array[]::text[], null
  from task_three
  union all
  select task_three.id, 'facebook', 'One failed channel, zero duplicates', 'Retry only what failed, keep the same idempotency key, and leave the published posts alone.', 98, true, 1, array[]::text[], null
  from task_three
),
approvals_three as (
  insert into approval_decisions (task_id, channel, status, reviewer_name, reviewed_at, note)
  select task_three.id, 'linkedin', 'approved', 'approver@example.com', now() - interval '120 minutes', null
  from task_three
  union all
  select task_three.id, 'facebook', 'approved', 'approver@example.com', now() - interval '120 minutes', null
  from task_three
),
attempts_three as (
  insert into publish_attempts (task_id, channel, account_id, idempotency_key, status, published_at, external_post_id, last_error)
  select task_three.id, 'linkedin', 'linkedin-main', 'fbf498a05e5302bd3734fa0d1751e249288f5eaaaa04f372d074be8f14d399d2', 'published', now() - interval '46 minutes', 'li_445566', null
  from task_three
  union all
  select task_three.id, 'facebook', 'facebook-main', '4cdd049a3b7c04561c71f6772d7d01429e0854b5a856d0756d03be916f5b22ba', 'failed', null, null, 'Facebook API answered 503 (temporary outage). Safe to retry.'
  from task_three
)
insert into execution_events (task_id, stage, status, message, latency_ms, estimated_cost_usd, created_at)
select task_three.id, 'ingest', 'ok', 'Created by editor@example.com from the panel.', 15, 0, now() - interval '300 minutes'
from task_three
union all
select task_three.id, 'fetch-source', 'ok', 'Source fetched and validated against the scrape allowlist.', 702, 0, now() - interval '299 minutes'
from task_three
union all
select task_three.id, 'extract-article', 'ok', 'Readable article extracted from the page.', 1187, 0, now() - interval '298 minutes'
from task_three
union all
select task_three.id, 'generate-social-copy', 'ok', 'Drafts generated for 2 channels.', 2940, 0.12, now() - interval '296 minutes'
from task_three
union all
select task_three.id, 'request-approval', 'needs_approval', 'Approval requested by editor@example.com.', 8, 0, now() - interval '190 minutes'
from task_three
union all
select task_three.id, 'approve', 'ok', 'Approved by approver@example.com.', 210, 0, now() - interval '120 minutes'
from task_three
union all
select task_three.id, 'publish-channel', 'retryable_error', 'LinkedIn published. Facebook failed with a temporary error and can be retried.', 4110, 0, now() - interval '45 minutes'
from task_three;

insert into prompt_templates (brand, channel, locale, content_type, version, status, template)
values
  ('Quillstone Media', 'base', 'en-US', 'article', 4, 'active', 'Summarize the source in an executive tone, keep verifiable facts and return typed JSON with editorial angle and risks.'),
  ('Quillstone Media', 'linkedin', 'en-US', 'article', 3, 'active', 'Generate LinkedIn copy with a strong opening, enterprise clarity, no hype or unverifiable claims.');

insert into integration_bindings (provider, environment, status, scopes, last_rotated_at)
values
  ('openai', 'dev', 'healthy', array['generation', 'summaries'], now() - interval '7 hours'),
  ('fal', 'dev', 'warning', array['image-generation'], now() - interval '7 hours 20 minutes'),
  ('linkedin', 'dev', 'healthy', array['publish'], now() - interval '7 hours 50 minutes'),
  ('facebook', 'dev', 'healthy', array['publish'], now() - interval '7 hours 50 minutes'),
  ('instagram', 'dev', 'healthy', array['publish'], now() - interval '7 hours 50 minutes');

-- Measured from the text, never typed by hand.
update channel_drafts set character_count = char_length(body);
