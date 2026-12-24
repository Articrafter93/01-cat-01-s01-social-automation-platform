import * as Sentry from "@sentry/nextjs";
import { NextResponse } from "next/server";
import { z, ZodError } from "zod";
import { DomainError } from "@/lib/api/errors";
import { maskVisitorData } from "@/lib/observability/sentry-options";

export function ok(data: unknown, init?: ResponseInit) {
  return NextResponse.json({ data }, init);
}

export function fail(error: string, status = 400, details?: unknown) {
  return NextResponse.json({ error, details }, { status });
}

/** The JSON body of a request. An empty body counts as {}, and anything unreadable is the caller's 400. */
export async function readJson(request: Request): Promise<unknown> {
  const text = await request.text();
  if (text.trim() === "") {
    return {};
  }

  try {
    return JSON.parse(text);
  } catch {
    throw new DomainError("The request body must be valid JSON.", 400);
  }
}

export function handleRouteError(error: unknown) {
  if (error instanceof ZodError) {
    return fail("Validation error", 422, z.flattenError(error));
  }

  if (error instanceof DomainError) {
    return fail(error.message, error.status);
  }

  // Unexpected errors must not leak internal details (DB driver messages, stack hints) to the client.
  // They go to error tracking, which this catch would otherwise hide them from, and to the server log
  // with visitor data masked, because a driver message can repeat the values of a row.
  // The report's id is in both, so one leads to the other.
  const reportId = Sentry.captureException(error);
  console.error("[api] unexpected error", reportId, maskVisitorData(error instanceof Error ? `${error.name}: ${error.message}` : "unknown"));
  return fail("Internal server error", 500);
}
