import type { Metadata } from "next";
import Link from "next/link";
import { DemoFooter } from "@/components/layout/demo-footer";
import { DEMO_BRAND } from "@/lib/brand";

export const metadata: Metadata = {
  title: "Privacy",
  description: "What this demo stores, who processes it, and for how long.",
  alternates: { canonical: "/privacy" },
};

export default function PrivacyPage() {
  return (
    <main className="mx-auto max-w-3xl px-6 py-12 md:py-16">
      <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">Privacy</p>
      <h1 className="mt-4 font-display text-4xl font-semibold">What this demo keeps</h1>
      <div className="prose prose-neutral mt-8 max-w-none dark:prose-invert">
        <p>
          This is a public demo. {DEMO_BRAND} is a fictional company, and its publications, reviewers and connections
          are invented. Please do not type personal or confidential information.
        </p>
        <h2>What is stored</h2>
        <ul>
          <li>
            <strong>Your copy of the demo data:</strong> what you create or change, under a random identifier. Only your
            browser can open it.
          </li>
          <li>
            <strong>Cookies:</strong> one with that random identifier and the ones that keep you signed in to the demo
            role. There are no advertising or analytics cookies.
          </li>
          <li>
            <strong>Theme:</strong> your choice of light or dark, kept in this browser.
          </li>
        </ul>
        <h2>Error reports</h2>
        <p>
          When something fails, a technical report goes to Better Stack, the error-tracking provider. It carries the
          error, the place in the code, the page path, the steps before it, and your browser and operating system. It does
          not carry cookies, your random identifier, your network address or what you typed in the forms. A report from
          your browser goes straight to Better Stack, so its servers see the address it comes from, as any website does.
        </p>
        <h2>Who processes it</h2>
        <p>
          Vercel hosts the demo, Upstash stores your copy of the data and Better Stack receives the error reports. To stop
          abuse, the app also counts requests per network address for up to a day, in memory only.
        </p>
        <h2>For how long</h2>
        <p>
          Your copy is deleted automatically 24 hours after your last change. Error reports stay in Better Stack&apos;s
          United States region for the retention period of its plan. The hosting provider keeps its own standard request
          logs.
        </p>
        <h2>What never happens</h2>
        <p>
          The demo does not download the URLs you enter, does not send your text to an AI model and does not post to any
          social network.
        </p>
      </div>
      <p className="mt-10">
        <Link href="/dashboard" className="text-sm font-semibold text-primary underline underline-offset-4">
          Back to the demo
        </Link>
      </p>
      <DemoFooter className="mt-10 text-left" />
    </main>
  );
}
