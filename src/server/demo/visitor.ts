import { cookies } from "next/headers";
import { cache } from "react";
import { DomainError } from "@/lib/api/errors";
import { isVisitorId, VISITOR_COOKIE } from "@/lib/visitor-id";
import { assertRequestAllowed } from "@/server/demo/rate-limit";

/**
 * The id of the visitor making this request, from the cookie proxy.ts issues.
 *
 * It is deliberately unrelated to the signed-in demo account: switching from Editor to Approver
 * keeps the same id, so the same visitor can approve what they just created.
 *
 * Cached for the duration of a page render: a page that reads twice is still one request.
 */
export const getVisitorId = cache(async (): Promise<string> => {
  // Every read and write of demo data asks for the visitor first, so one check covers them all.
  await assertRequestAllowed();
  const value = (await cookies()).get(VISITOR_COOKIE)?.value;

  if (!isVisitorId(value)) {
    throw new DomainError("Your demo session was not found. Allow cookies and sign in again.", 401);
  }

  return value;
});
