import * as Sentry from "@sentry/nextjs";

export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    await import("./sentry.server.config");
  }
}

// Reports errors thrown in Server Components and server actions. Route handlers catch theirs, so
// lib/api/responses.ts reports them, and proxy.ts reports its own.
export const onRequestError = Sentry.captureRequestError;
