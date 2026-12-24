"use client";

// Replaces the root layout when the app itself fails to render, so it brings its own <html> and <body>.
import * as Sentry from "@sentry/nextjs";
import { useEffect } from "react";
import "@/app/globals.css";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    // An error with a digest comes from the server, which already reported it (instrumentation.ts).
    if (!error.digest) {
      Sentry.captureException(error);
    }
  }, [error]);

  return (
    <html lang="en">
      <body>
        <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 px-6 text-center">
          <h1 className="text-3xl font-semibold">Something went wrong</h1>
          <p className="text-sm leading-7 text-muted-foreground">The page could not be displayed. Try again.</p>
          <button type="button" onClick={() => window.location.reload()} className="rounded-full bg-primary px-5 py-3 text-sm text-primary-foreground">
            Try again
          </button>
        </main>
      </body>
    </html>
  );
}
