import { headers } from "next/headers";
import { DomainError } from "@/lib/api/errors";

/**
 * Limits for a public demo with no accounts, counted per network address.
 *
 * The free Redis plan has a monthly command quota and a small size limit, and other demos share the
 * database, so one visitor in a loop must not be able to spend it. The counters live in process
 * memory on purpose: counting in Redis would spend the very quota they protect. Each serverless
 * instance keeps its own, so this stops a loop, not a distributed attack; that belongs to the hosting
 * platform's firewall. Addresses are never stored or logged, and leave memory with their window.
 */
const MINUTE = 60_000;
export const REQUEST_LIMIT = { max: 240, windowMs: MINUTE };
// A person trying everything stays under a few hundred. Without this one, a slow loop could still
// spend the month's quota in two days while respecting the limit per minute.
export const DAILY_LIMIT = { max: 3_000, windowMs: 24 * 60 * MINUTE };
export const NEW_COPY_LIMIT = { max: 30, windowMs: 10 * MINUTE };
export const MAX_TRACKED = 5_000;

type Counter = { count: number; resetsAt: number };
// Pinned to globalThis because Next.js can load this module once for the pages and once for the API: with a
// map each, one address would get the limit twice.
const globalForCounters = globalThis as unknown as { __socialAutomationRequestCounters?: Map<string, Counter> };
const counters = (globalForCounters.__socialAutomationRequestCounters ??= new Map());

/** Counts one use and says whether it is still within the limit. */
export function withinLimit(key: string, limit: { max: number; windowMs: number }, now = Date.now()): boolean {
  const current = counters.get(key);
  if (current && current.resetsAt > now) {
    current.count += 1;
    return current.count <= limit.max;
  }

  if (counters.size >= MAX_TRACKED) {
    for (const [storedKey, counter] of counters) {
      if (counter.resetsAt <= now) counters.delete(storedKey);
    }
    // Still full of live windows: drop the oldest entry rather than grow without end.
    const oldest = counters.keys().next().value;
    if (counters.size >= MAX_TRACKED && oldest !== undefined) counters.delete(oldest);
  }

  counters.delete(key);
  counters.set(key, { count: 1, resetsAt: now + limit.windowMs });
  return true;
}

/** The visitor's address as the hosting platform reports it, or null outside a request (unit tests). */
async function clientAddress(): Promise<string | null> {
  try {
    const requestHeaders = await headers();
    return requestHeaders.get("x-real-ip") ?? requestHeaders.get("x-forwarded-for")?.split(",")[0]?.trim() ?? null;
  } catch {
    return null;
  }
}

async function assertWithin(name: string, limit: { max: number; windowMs: number }, wait = "a few minutes") {
  const address = await clientAddress();
  if (address && !withinLimit(`${name}:${address}`, limit)) {
    throw new DomainError(`Too many requests from your network. Wait ${wait} and try again.`, 429);
  }
}

export async function assertRequestAllowed() {
  await assertWithin("request", REQUEST_LIMIT);
  await assertWithin("day", DAILY_LIMIT, "until tomorrow");
}
export const assertNewCopyAllowed = () => assertWithin("copy", NEW_COPY_LIMIT);
