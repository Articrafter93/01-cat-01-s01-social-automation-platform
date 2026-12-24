import Link from "next/link";
import type { ReactNode } from "react";
import { BarChart3, Bot, CheckCheck, Clock3, Home, LogOut, Settings2 } from "lucide-react";
import { auth, signOut } from "@/auth";
import { DemoFooter } from "@/components/layout/demo-footer";
import { ThemeToggle } from "@/components/layout/theme-toggle";
import { ANNOUNCER_ID } from "@/lib/announcer";
import { DEMO_BRAND } from "@/lib/brand";
import { roleLabels } from "@/lib/labels";
import { cn } from "@/lib/utils";
import { getRequiredRole } from "@/server/auth/policy";
import { hasRole } from "@/server/auth/rbac";

const navigation = [
  { href: "/dashboard", label: "Dashboard", icon: Home },
  { href: "/publications/new", label: "New publication", icon: Bot },
  { href: "/approvals", label: "Approvals", icon: CheckCheck },
  { href: "/history", label: "History", icon: Clock3 },
  { href: "/observability", label: "Observability", icon: BarChart3 },
  { href: "/settings", label: "Settings", icon: Settings2 },
];

export async function AppShell({
  children,
  currentPath,
  title,
  eyebrow,
  showAnnouncements = false,
}: {
  children: ReactNode;
  currentPath: string;
  title: string;
  eyebrow: string;
  /** For a page where the card with the message goes away with the action. */
  showAnnouncements?: boolean;
}) {
  const session = await auth();
  const userEmail = session?.user?.email ?? "Active session";
  // The page already called its guard, so there is a role; without one, no link is shown.
  const role = session?.user?.role;
  const roleLabel = role ? roleLabels[role] : null;
  // Same route map the guards use: a link only appears if the page behind it would open.
  const visibleNavigation = navigation.filter((item) => {
    const requiredRole = getRequiredRole(item.href);
    return role && requiredRole && hasRole(role, requiredRole);
  });

  return (
    <div className="min-h-screen px-4 py-4 md:px-6 lg:px-8">
      <a
        href="#content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-10 focus:rounded-full focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:text-primary-foreground"
      >
        Skip to content
      </a>
      {/* Filled by the action buttons. It lives here because the card with the button can disappear. */}
      <p
        id={ANNOUNCER_ID}
        role="status"
        className={
          showAnnouncements
            ? // Empty, it is see-through and not hidden: a live region that was hidden may not be read when it fills.
              "pointer-events-none fixed bottom-6 left-1/2 z-10 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-full border border-border bg-card px-5 py-3 text-sm font-medium text-success shadow-panel empty:opacity-0"
            : "sr-only"
        }
      />
      {/* In one column, the first row is only as tall as the menu: a short page must not stretch it. */}
      <div className="mx-auto grid min-h-[calc(100vh-2rem)] max-w-[1600px] grid-rows-[auto_1fr] gap-4 lg:grid-cols-[280px_minmax(0,1fr)] lg:grid-rows-none">
        <aside className="flex flex-col rounded-[32px] lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)] lg:self-start border border-border/70 bg-card/90 p-5 shadow-panel backdrop-blur-sm">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-[0.22em] text-muted-foreground">{DEMO_BRAND}</p>
              <p className="mt-2 break-words font-display text-2xl font-semibold leading-tight">Social Automation</p>
            </div>
            <ThemeToggle />
          </div>

          {/* The sidebar is as tall as the window and only the menu scrolls: switching roles is always in view. */}
          <div className="mt-8 hidden rounded-[26px] bg-accent/70 p-4 lg:[@media(min-height:820px)]:block">
            <p className="text-sm font-semibold">Workspace</p>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              Manage drafts, approvals and publications from a single place.
            </p>
          </div>

          <nav aria-label="Main" className="mt-4 flex flex-wrap gap-1 lg:mt-6 lg:block lg:min-h-0 lg:flex-1 lg:space-y-2 lg:overflow-y-auto lg:p-1">
            {visibleNavigation.map((item) => {
              const Icon = item.icon;
              const active = currentPath === item.href;
              const className = cn(
                "flex items-center gap-2 rounded-2xl px-3 py-2.5 text-sm transition-colors duration-180 lg:gap-3 lg:px-4 lg:py-3",
                active ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted hover:text-foreground",
              );

              if (active) {
                return (
                  <span key={item.href} aria-current="page" className={className}>
                    <Icon className="h-4 w-4" />
                    {item.label}
                  </span>
                );
              }

              return (
                <Link key={item.href} href={item.href} className={className}>
                  <Icon className="h-4 w-4" />
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="mt-auto pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-[22px] border border-border/70 bg-background/60 p-3 lg:block lg:p-4">
              <div>
                <p className="hidden text-xs uppercase tracking-[0.18em] text-muted-foreground lg:block">Session</p>
                <p className="break-words text-sm font-medium leading-snug lg:mt-2">{userEmail}</p>
                <p className="text-xs text-muted-foreground">{roleLabel}</p>
              </div>
              {/*
                Logout via a server action: signOut() clears the
                Auth.js session cookie and redirects to /login, one click away
                from another role. The visitor cookie stays, so the next role
                sees the same data.
              */}
              <form
                action={async () => {
                  "use server";
                  await signOut({ redirectTo: "/login" });
                }}
                className="lg:mt-4"
              >
                <button
                  type="submit"
                  className="flex w-full items-center justify-center gap-2 rounded-2xl border border-border bg-card px-4 py-2 text-sm font-medium text-foreground transition-colors duration-180 hover:bg-muted"
                >
                  <LogOut className="h-4 w-4" />
                  Switch role or sign out
                </button>
              </form>
            </div>
          </div>
        </aside>

        <main id="content" tabIndex={-1} className="min-w-0 rounded-[32px] outline-none border border-border/70 bg-card/70 p-5 shadow-panel backdrop-blur-sm md:p-8">
          <header className="border-b border-border/80 pb-6">
            <p className="text-xs uppercase tracking-[0.24em] text-muted-foreground">{eyebrow}</p>
            <h1 className="mt-3 break-words font-display text-4xl font-semibold tracking-tight">{title}</h1>
          </header>
          <div className="pt-6">{children}</div>
        </main>
      </div>
      <DemoFooter className="py-5" />
    </div>
  );
}




