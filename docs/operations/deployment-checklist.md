# Deployment checklist: live demo

## Before merging to `main`
A merge to `main` deploys to production, but the live demo address does not follow it: it is an alias set by hand.

- `npm run typecheck`, `lint`, `test` and `build` pass, and `npm audit` reports nothing.
- Variables set for Production, by name: `AUTH_SECRET`, `NEXT_PUBLIC_DEMO_AUTH`, `UPSTASH_REDIS_REST_URL`, `UPSTASH_REDIS_REST_TOKEN` and `NEXT_PUBLIC_SENTRY_DSN`.
- `NEXT_PUBLIC_DEMO_AUTH` and `NEXT_PUBLIC_SENTRY_DSN` are in place before the build: both are fixed at build time.
- No Supabase variables: they turn the demo access off.
- Optional: `ALLOWED_SCRAPE_HOSTS`, a comma-separated list of the only hosts a source address can have. Without it, any public host is accepted.
- Optional: `APP_BASE_URL`, the public address used in canonical links, `robots.txt` and the sitemap. Without it, they point to the live demo.

## After the deploy
Check the new version on the project's own domain, which follows `main`. Then move the live demo to it and repeat the checks there:

`vercel alias set <new-deployment-url> social-automation-platform.vercel.app`

- The three roles enter with one click.
- Create a publication, request approval, reject it with the other role, change a draft, send it again, approve it, and reload: the changes are still there.
- A private window starts from fresh data.
- An unknown address shows the app's own 404.
- The browser console has no errors.
- The uptime monitor is up and error tracking shows nothing new.

## If Supabase is connected one day
This path is tested against a fake client, not against a real database. It needs a real sign-in provider first, because the demo access stays off.

1. Run `supabase/schema.sql`. It creates the `cat_01_s01` schema with row level security on and no public policy.
2. Add `cat_01_s01` to the exposed schemas of the project's API settings.
3. Run `supabase/seed.sql` only on an empty sandbox: it deletes what the schema holds.
4. Set `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`, on the server only. `DATA_SOURCE_MODE=local`, or `APP_DATA_SOURCE=local`, keeps the demo store even with them.

Known gaps of this path, to close first:
- Creating a publication, sending it for approval, approving it and rejecting it are several writes each. If one fails halfway, the task can move on without its decisions or its event. Only the step that closes the task after its last channel is approved can be repeated.
- A channel sent twice when creating a publication is not merged into one, as the demo does.
- A draft cannot be edited. The page does not offer it and the API answers `501`, because the status, the text, the decision and the event would be separate writes: an approval could cross an edit and cover a text nobody reviewed. It needs a database function that does the four in one transaction, and the same comparison of revisions when approving or rejecting.
- An edited template leaves no event, and its last change has no date. `execution_events.task_id` cannot be null, so an event without a publication does not fit, and `supabase/seed.sql` does not have the two template events of the demo.
- A failed or queued channel has no time: `publish_attempts` only keeps when it was created and when it was published.
- Nothing is labeled as simulated: the tables have no column for it, so the sample costs and drafts would look real.
