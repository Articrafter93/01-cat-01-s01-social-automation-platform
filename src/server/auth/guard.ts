import { redirect } from "next/navigation";
import { auth } from "@/auth";
import { getRequiredRole } from "@/server/auth/policy";
import { hasRole, isUserRole } from "@/server/auth/rbac";
import { DomainError } from "@/lib/api/errors";
import type { UserRole } from "@/lib/types";

/**
 * Authoritative authorization boundary.
 *
 * RBAC is enforced here, in the route handlers and pages, and not in proxy.ts: a matcher that misses a
 * path, or a request that skips the proxy, must not be enough to get in. The proxy only sends away
 * requests without a session cookie, and never reads the role.
 *
 * Both guards take the route and look its role up in the map (policy.ts), the same one the menu and
 * the buttons read. A route that is not in the map is refused to everybody.
 */

/** The role of this session, or null without a session or with a role that is not one of ours. */
async function resolveRole(): Promise<UserRole | null> {
  const role = (await auth())?.user?.role;
  return isUserRole(role) ? role : null;
}

function requiredRoleFor(pathname: string, method: string): UserRole {
  const required = getRequiredRole(pathname, method);
  if (!required) {
    throw new Error(`${method} ${pathname} has no role in the route map.`);
  }
  return required;
}

/**
 * For API route handlers. Throws a {@link DomainError} (401/403) that
 * `handleRouteError` maps to a JSON response. Call inside the handler's
 * try/catch before any work.
 */
export async function requireApiRole(pathname: string, method: string): Promise<UserRole> {
  const minimumRole = requiredRoleFor(pathname, method);
  const role = await resolveRole();

  if (!role) {
    throw new DomainError("Authentication required", 401);
  }

  if (!hasRole(role, minimumRole)) {
    throw new DomainError("Forbidden", 403);
  }

  return role;
}

/**
 * For server-component pages. Redirects unauthenticated users to /login and
 * under-privileged users back to /dashboard. The denied redirect carries the
 * attempted path and the role it requires as query params, so the dashboard can
 * surface an explicit "access denied" notice instead of bouncing the user
 * silently (a silent bounce reads as a bug to anyone evaluating the app).
 */
export async function requirePageRole(pathname: string): Promise<UserRole> {
  const minimumRole = requiredRoleFor(pathname, "GET");
  const role = await resolveRole();

  if (!role) {
    redirect(`/login?callbackUrl=${encodeURIComponent(pathname)}`);
  }

  if (!hasRole(role, minimumRole)) {
    redirect(`/dashboard?denied=${encodeURIComponent(pathname)}&need=${minimumRole}`);
  }

  return role;
}
