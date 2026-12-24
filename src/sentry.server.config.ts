// Error tracking for the Node.js runtime. Loaded by instrumentation.ts.
import * as Sentry from "@sentry/nextjs";
import { sentryOptions, withoutVisitCounters } from "@/lib/observability/sentry-options";

Sentry.init({
  ...sentryOptions(process.env.NEXT_PUBLIC_SENTRY_DSN, process.env.VERCEL_ENV),
  // The last one replaces the SDK's own, with the same settings except its count of every request answered.
  integrations: (defaults) => [
    ...withoutVisitCounters(defaults),
    Sentry.httpIntegration({ sessions: false, disableIncomingRequestSpans: true }),
  ],
});
