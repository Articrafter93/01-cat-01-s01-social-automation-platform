import type { Metadata } from "next";
import Link from "next/link";
import { DemoFooter } from "@/components/layout/demo-footer";
import { Button } from "@/components/ui/button";
import { DEMO_BRAND } from "@/lib/brand";

export const metadata: Metadata = { title: "Page not found" };

export default function NotFound() {
  return (
    <main className="mx-auto flex min-h-screen max-w-xl flex-col items-center justify-center gap-6 px-6 py-16 text-center">
      <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">{DEMO_BRAND} · 404</p>
      <h1 className="font-display text-4xl font-semibold">This page is not in the calendar</h1>
      <p className="text-sm leading-7 text-muted-foreground">
        The address may be wrong, or it points to a publication from another visit: demo data is deleted after 24 hours.
      </p>
      <div className="flex flex-wrap justify-center gap-3">
        <Button asChild>
          <Link href="/dashboard">Go to the dashboard</Link>
        </Button>
        <Button asChild variant="secondary">
          <Link href="/login?change=role">Choose a demo role</Link>
        </Button>
      </div>
      <DemoFooter />
    </main>
  );
}
