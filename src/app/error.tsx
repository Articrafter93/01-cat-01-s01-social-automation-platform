"use client";

import * as Sentry from "@sentry/nextjs";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { startTransition, useEffect } from "react";
import { DemoFooter } from "@/components/layout/demo-footer";
import { Button } from "@/components/ui/button";
import { TOO_MANY_REQUESTS } from "@/lib/api/errors";
import { DEMO_BRAND } from "@/lib/brand";

// The error goes to error tracking. The visitor gets a way forward, not a stack trace.
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const router = useRouter();

  // `reset` alone paints again what the server already answered. The page has to be asked for again.
  function tryAgain() {
    startTransition(() => {
      router.refresh();
      reset();
    });
  }

  useEffect(() => {
    // An error with a digest comes from the server, which already reported it (instrumentation.ts).
    if (!error.digest) {
      Sentry.captureException(error);
    }
  }, [error]);

  const tooMany = error.digest === TOO_MANY_REQUESTS;

  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">{DEMO_BRAND}</p>
      <h1 className="font-display text-4xl font-semibold">{tooMany ? "Too many requests" : "Something went wrong"}</h1>
      <p role="alert" className="text-sm leading-7 text-muted-foreground">
        {tooMany
          ? "Your network has reached a limit of this public demo. The short one clears in a few minutes, and the daily one, in up to 24 hours."
          : "The page could not be loaded. Wait a moment and try again, or go back and choose a demo role."}
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button onClick={tryAgain}>Try again</Button>
        <Button asChild variant="secondary">
          <Link href="/login?change=role">Choose a demo role</Link>
        </Button>
      </div>
      <DemoFooter />
    </main>
  );
}
