import { wrapMiddlewareWithSentry } from "@sentry/nextjs";
import { NextResponse } from "next/server";
import type { NextRequest } from "next/server";
import { createVisitorId, isVisitorId, VISITOR_COOKIE, VISITOR_COOKIE_MAX_AGE_SECONDS } from "@/lib/visitor-id";
import { getRequiredRole } from "@/server/auth/policy";

// Auth.js session cookie names (dev and secure/prod variants).
const SESSION_COOKIES = ["authjs.session-token", "__Secure-authjs.session-token"];

/**
 * Lets the request through, making sure it carries a visitor id. A missing or malformed one is
 * replaced both in the request, so this same request already reads the right demo data, and in the
 * browser. The cookie is httpOnly and unrelated to the demo account (lib/visitor-id.ts). It is set
 * again on every visit, so it always outlives the data, which lasts 24 hours after the last change.
 */
function continueWithVisitor(request: NextRequest) {
  const current = request.cookies.get(VISITOR_COOKIE)?.value;
  const visitorId = isVisitorId(current) ? current : createVisitorId();
  request.cookies.set(VISITOR_COOKIE, visitorId);
  const response = NextResponse.next({ request: { headers: new Headers(request.headers) } });
  response.cookies.set(VISITOR_COOKIE, visitorId, {
    httpOnly: true,
    sameSite: "lax",
    secure: request.nextUrl.protocol === "https:",
    path: "/",
    maxAge: VISITOR_COOKIE_MAX_AGE_SECONDS,
  });
  return response;
}

/**
 * Coarse gate: redirects clearly-unauthenticated requests away from
 * protected paths before they reach the server. It deliberately does NOT
 * decode or verify the session and is NOT the security boundary: access must not
 * depend on a matcher. Role verification and signature checks happen in the guards
 * that every page and handler calls (`requireApiRole`/`requirePageRole`).
 * A forged cookie passes here but is rejected by those guards.
 */
function handleRequest(request: NextRequest) {
  const { pathname } = request.nextUrl;

  if (!getRequiredRole(pathname, request.method)) {
    return continueWithVisitor(request);
  }

  const hasSession = SESSION_COOKIES.some((name) => request.cookies.has(name));

  if (hasSession) {
    return continueWithVisitor(request);
  }

  if (pathname.startsWith("/api/")) {
    return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  }

  const loginUrl = new URL("/login", request.url);
  loginUrl.searchParams.set("callbackUrl", pathname);
  return NextResponse.redirect(loginUrl);
}

// Next.js does not pass an error thrown in this file to instrumentation.ts, and one here breaks every page,
// so it is reported from here.
export const proxy = wrapMiddlewareWithSentry(handleRequest);

export const config = {
  matcher: [
    "/login",
    "/dashboard",
    "/dashboard/:path*",
    "/approvals",
    "/approvals/:path*",
    "/history",
    "/history/:path*",
    "/observability",
    "/observability/:path*",
    "/settings",
    "/settings/:path*",
    "/publications",
    "/publications/:path*",
    "/api/publications",
    "/api/publications/:path*",
    "/api/executions",
    "/api/executions/:path*",
    "/api/settings",
    "/api/settings/:path*",
  ],
};
