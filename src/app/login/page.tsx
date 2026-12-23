import type { Metadata } from "next";
import { redirect } from "next/navigation";
import { AuthError } from "next-auth";
import { auth, signIn } from "@/auth";
import { DemoFooter } from "@/components/layout/demo-footer";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { Button } from "@/components/ui/button";
import { DEMO_BRAND } from "@/lib/brand";
import { DEMO_ACCOUNTS } from "@/lib/demo-accounts";
import { isDemoAccessEnabled } from "@/server/auth/policy";
import { safeReturnPath } from "@/server/auth/return-path";

export const metadata: Metadata = {
  title: "Choose a demo role",
  alternates: { canonical: "/login" },
};

type LoginPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

export default async function LoginPage({ searchParams }: LoginPageProps) {
  const session = await auth();
  const resolvedParams = (await searchParams) ?? {};

  const failed = typeof resolvedParams.error === "string";

  // Only a session with a role goes on: the guards send any other one back here. Who comes to change roles
  // stays, session included, and so does who has to read that the change failed.
  if (session?.user?.role && resolvedParams.change === undefined && !failed) {
    redirect("/dashboard");
  }

  const callbackUrl = safeReturnPath(resolvedParams.callbackUrl);
  const demoAccessEnabled = isDemoAccessEnabled();

  // Only the role travels from the browser. Whether it gets in is decided in auth.config.ts.
  async function enterDemo(formData: FormData) {
    "use server";

    // Checked again: a form can be sent with any value.
    const target = safeReturnPath(formData.get("callbackUrl"));

    try {
      await signIn("credentials", { role: String(formData.get("role") ?? ""), redirectTo: target });
    } catch (caughtError) {
      if (caughtError instanceof AuthError) {
        redirect(`/login?error=denied&callbackUrl=${encodeURIComponent(target)}`);
      }

      throw caughtError;
    }
  }

  return (
    <main className="mx-auto flex min-h-screen max-w-5xl flex-col justify-center gap-5 px-4 py-5 md:gap-8 md:px-6 md:py-10">
      <header className="flex items-start justify-between gap-4">
        <div>
          <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">{DEMO_BRAND}</p>
          <h1 className="mt-2 font-display text-3xl font-semibold tracking-tight md:mt-4 md:text-5xl">
            Social Automation Platform
          </h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-muted-foreground md:mt-4 md:text-base md:leading-7">
            One approval gate between a source and every social channel. Pick a role to try it: no account, no password.
          </p>
        </div>
        <ThemeToggle />
      </header>

      {failed ? (
        <p role="alert" className="rounded-2xl border border-danger/50 bg-danger/10 px-4 py-3 text-sm font-medium text-danger">
          That demo role is not available. Pick one of the three below.
        </p>
      ) : null}

      {demoAccessEnabled ? (
        <ul className="grid gap-3 md:grid-cols-3 md:gap-4">
          {DEMO_ACCOUNTS.map((account) => (
            <li key={account.role} className="flex rounded-[24px] border border-border bg-card p-4 shadow-panel md:p-6">
              <form action={enterDemo} className="flex w-full flex-col gap-3 md:gap-5">
                <input type="hidden" name="callbackUrl" value={callbackUrl} />
                <div className="flex-1">
                  <h2 className="font-display text-lg font-semibold md:text-xl">{account.label}</h2>
                  <p className="mt-1 text-sm leading-6 text-muted-foreground">{account.description}</p>
                </div>
                <Button type="submit" name="role" value={account.role} className="w-full">
                  Enter as {account.label}
                </Button>
              </form>
            </li>
          ))}
        </ul>
      ) : (
        <p className="rounded-[24px] border border-border bg-card p-6 text-sm text-muted-foreground">
          Demo access is turned off in this environment.
        </p>
      )}

      <p className="text-sm leading-6 text-muted-foreground">
        You get your own copy of the data. Sign out and switch roles at any time: your changes stay, and everything is
        deleted 24 hours after your last change.
      </p>

      <DemoFooter className="md:text-left" />
    </main>
  );
}
