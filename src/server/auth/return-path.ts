import { getRequiredRole } from "@/server/auth/policy";

const HOME = "/dashboard";
const HERE = "https://this-app.invalid";

/**
 * Where to go after entering: a page of this app, or the dashboard. The address comes from the link that
 * was opened, so it can be anybody's. "//other.site" and "/\other.site" also start with a slash, and a
 * browser reads both as another site: what counts is where the address really leads, not how it starts.
 */
export function safeReturnPath(value: unknown): string {
  if (typeof value !== "string" || !value.startsWith("/") || !URL.canParse(value, HERE)) {
    return HOME;
  }

  const { origin, pathname, search } = new URL(value, HERE);
  const isPage = !pathname.startsWith("/api/") && getRequiredRole(pathname) !== null;
  return origin === HERE && isPage ? pathname + search : HOME;
}
