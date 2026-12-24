# Operations runbook: live demo

The live demo runs on Vercel, keeps each visitor's copy in Upstash Redis and sends errors to Better Stack Errors. Better Stack also checks the public address every three minutes and sends an email when it is down. A new deploy reaches the live demo only when its address is moved to it, as `deployment-checklist.md` explains.

## Where to look
- **Requests and status codes:** the project's runtime logs in Vercel, filtered by path.
- **Latency:** the project's Observability section in Vercel, for the server time of each route (some of its metrics need a paid plan), and the uptime monitor in Better Stack, for the response time seen from outside.
- **Errors:** Better Stack Errors.

The monitor only opens the entry page, which does not read the store. So a broken Redis does not show there: it shows as errors, because each command gives up after five seconds. One that is only slow gives no error, just latency. The app's own Observability page is about the demo's publications, not about traffic.

## Incident: nobody can enter
1. Confirm `NEXT_PUBLIC_DEMO_AUTH=enabled` was set when the build ran. It is fixed at build time, so changing it takes a new deploy.
2. Confirm no Supabase variables are set. With a real backend configured, the demo access turns itself off.
3. Confirm `AUTH_SECRET` is set. Changing it ends every open session.
4. Check the three roles.

## Incident: pages show "Something went wrong"
1. Look at the error in Better Stack Errors. The report has the page path and the place in the code, not the visitor's data. A Redis failure starts with "The demo store failed" and gives the server's reason. "TimeoutError" means Redis did not answer within five seconds. "It refused every write although nobody else wrote" means Redis answers but does not save. For an API error, the server log line carries the id of the report.
2. If it comes from Redis, check the database in the Upstash console: status, commands used this month and size. The free plan has a monthly quota, and other demos share the database.
3. Quota spent: the demo stays down until the quota resets or the plan changes. Do not remove the Upstash variables to work around it: each serverless instance would keep its own copies and visitors would lose their changes at random.

## Incident: a visitor gets "Too many requests"
The app allows each network address 240 requests a minute, 3,000 a day and 30 new copies every ten minutes (`src/server/demo/rate-limit.ts`). A page that reads the data twice counts once. These refusals are not reported as errors. The counters live in the memory of each serverless instance, so the real limit is higher when several instances run. They stop a loop from one address. The page tells the visitor about both waits: a few minutes for the short limits, up to 24 hours for the daily one. A distributed attack needs a rate-limit rule in the hosting platform's firewall.

## Incident: compromised credential
1. Rotate it at the provider: Upstash token, `AUTH_SECRET` or the Better Stack key.
2. Update the variable in the hosting platform, deploy again and move the live demo to the new deployment.
3. Check the three roles before closing the incident.

## Rolling back
The live demo address is an alias set by hand, not one of the project's domains, so do not count on a promotion or a rollback in the hosting platform to move it. Point it at the previous deployment:

`vercel alias set <previous-deployment-url> social-automation-platform.vercel.app`

The same command with the newer deployment undoes it. Visitors' copies do not depend on the build, unless the key prefix in `src/server/repositories/persistence.ts` changed.

Look at what the previous version was before going back. The one before the private copies (commit `4d66a38`) keeps a single copy for everybody and asks for a password, so going back to it brings both behaviors back. Use it only to buy time while the fix is on its way.
