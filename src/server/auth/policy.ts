import { DEMO_ACCOUNTS, type DemoAccount } from "@/lib/demo-accounts";
import { hasSupabaseServerConfig } from "@/lib/supabase/config";
import type { UserRole } from "@/lib/types";

/**
 * The demo switch. Off by default everywhere, localhost included: without it nobody gets in. The
 * variable is read at build time, so changing it takes a new deploy.
 *
 * One-click access has no password, so it must never reach real data either: with a Supabase backend
 * configured it stays off, whatever the flag says.
 */
export function isDemoAccessEnabled(): boolean {
  return process.env.NEXT_PUBLIC_DEMO_AUTH === "enabled" && !hasSupabaseServerConfig();
}

/** The demo account a login asks for, or null when the switch is off or the account is not listed. */
export function resolveDemoAccount(role: unknown): DemoAccount | null {
  if (!isDemoAccessEnabled()) {
    return null;
  }

  return DEMO_ACCOUNTS.find((account) => account.role === role) ?? null;
}

export function findDemoAccountByEmail(email: unknown): DemoAccount | null {
  return DEMO_ACCOUNTS.find((account) => account.email === email) ?? null;
}

// The first prefix that matches decides. A path that is not here belongs to no protected area.
const ROLE_BY_PREFIX: ReadonlyArray<readonly [prefix: string, role: UserRole]> = [
  ["/settings", "admin"],
  ["/observability", "approver"],
  ["/approvals", "approver"],
  ["/dashboard", "editor"],
  ["/history", "editor"],
  ["/publications", "editor"],
  ["/api/settings/", "admin"],
  ["/api/executions", "approver"],
  ["/api/publications/", "editor"],
];

// Creating and sending for approval is the editor's part. These decide.
const APPROVER_ACTIONS = ["/approve", "/reject", "/retry"];

export function getRequiredRole(pathname: string, method = "GET"): UserRole | null {
  if (pathname === "/api/publications") {
    return "editor";
  }

  const decides = method === "POST" && APPROVER_ACTIONS.some((action) => pathname.endsWith(action));
  if (decides && pathname.startsWith("/api/publications/")) {
    return "approver";
  }

  return ROLE_BY_PREFIX.find(([prefix]) => pathname.startsWith(prefix))?.[1] ?? null;
}
