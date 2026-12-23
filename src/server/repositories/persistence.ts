import { Redis } from "@upstash/redis";

import { DomainError } from "@/lib/api/errors";
import { assertNewCopyAllowed } from "@/server/demo/rate-limit";
import { seedStore, type Store } from "@/server/repositories/demo-seed";

/**
 * Per-visitor persistence for the demo store.
 *
 * Every visitor works on a private copy of the seeded data, stored under a key built from the random
 * id in their cookie (`server/demo/visitor.ts`). The copy travels with the request: each call reads
 * it, changes its own object and writes it back. There is no module-level or `globalThis` collection
 * that two visitors served by the same instance could share.
 *
 * With Upstash credentials the copy lives in Redis, which survives across serverless invocations.
 * Without them (localhost, unit tests) it lives in a Map keyed by visitor. The Map holds serialized
 * JSON, as Redis does, so a caller can never keep a live reference to what is stored.
 */
const KEY_PREFIX = "social-automation:demo-state:v2:";

/** A visitor's copy deletes itself this long after its last change. */
export const STATE_TTL_SECONDS = 60 * 60 * 24;

/** Without Redis the copies live in process memory, so their number is capped as well. */
export const MAX_LOCAL_VISITORS = 200;

/** Keeps a copy small however many actions a visitor runs. The oldest events go first. */
export const MAX_EVENTS = 200;

const MAX_WRITE_ATTEMPTS = 8;

/** The client waits without end by default. Longer than this and the visitor gets an error, and we get a report. */
export const STORE_TIMEOUT_MS = 5_000;

type LocalEntry = { json: string; version: number; expiresAt: number };

// Pinned to globalThis only so that dev-mode HMR and separate module instances see the same Map.
const globalForLocalStates = globalThis as unknown as { __socialAutomationLocalStates?: Map<string, LocalEntry> };
const localStates = (globalForLocalStates.__socialAutomationLocalStates ??= new Map());

// Replaces the copy only if it is still the version that was read, in one atomic step on the server.
// The expiry is part of the same write, so no copy can outlive it.
export const REPLACE_IF_UNCHANGED = `
local current = redis.call("GET", KEYS[1])
if not current or cjson.decode(current).version ~= tonumber(ARGV[1]) then
  return 0
end
redis.call("SET", KEYS[1], ARGV[2], "EX", tonumber(ARGV[3]))
return 1
`;

let client: Redis | null = null;
let resolved = false;

function getClient(): Redis | null {
  if (resolved) {
    return client;
  }

  resolved = true;
  const url = process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.UPSTASH_REDIS_REST_TOKEN;

  if (url && token) {
    // As a function, so each command gets its own clock and one that runs out is not sent again: a save that
    // was cut may have arrived.
    client = new Redis({ url, token, signal: () => AbortSignal.timeout(STORE_TIMEOUT_MS) });
  }

  return client;
}

/**
 * Waits for a Redis command and hides what it carried if it fails. The client's error quotes the whole
 * command, which holds the visitor's copy, or several visitors' when it sends commands together. That
 * message would reach the server log and error tracking, so only the server's reason goes on, and
 * without `cause`, because error tracking reports that one too.
 */
async function ask<T>(command: Promise<T>): Promise<T> {
  try {
    return await command;
  } catch (error) {
    const name = error instanceof Error ? error.name : "unknown";
    const reason = error instanceof Error && name === "UpstashError" ? error.message.split(", command was:")[0].slice(0, 200) : name;
    throw new Error(`The demo store failed: ${reason}`);
  }
}

export function isPersistenceEnabled(): boolean {
  return Boolean(process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN);
}

export function stateKey(visitorId: string): string {
  return `${KEY_PREFIX}${visitorId}`;
}

function readLocal(key: string): LocalEntry | null {
  const entry = localStates.get(key);
  return entry && entry.expiresAt > Date.now() ? entry : null;
}

function writeLocal(key: string, state: Store) {
  // Deleting first moves the visitor to the end, so the Map is always ordered by last change: the
  // front holds the expired copies and, past the limit, the ones nobody has touched for longest.
  const now = Date.now();
  localStates.delete(key);
  localStates.set(key, { json: JSON.stringify(state), version: state.version, expiresAt: now + STATE_TTL_SECONDS * 1000 });
  for (const [storedKey, entry] of localStates) {
    if (entry.expiresAt > now && localStates.size <= MAX_LOCAL_VISITORS) {
      break;
    }
    localStates.delete(storedKey);
  }
}

/**
 * The visitor's own copy of the demo data. A first visit, or one after the copy expired, starts from
 * a fresh seed, which is stored right away so its relative dates stay put between requests.
 */
export async function loadState(visitorId: string): Promise<Store> {
  const key = stateKey(visitorId);
  const redis = getClient();

  if (redis) {
    const saved = await ask(redis.get<Store>(key));
    if (saved) {
      return saved;
    }

    await assertNewCopyAllowed();
    // Two requests of a new visitor can both miss. NX lets only the first seed through, so a late
    // one can never overwrite a copy that already exists; the loser reads the winner's.
    const fresh = seedStore();
    const created = await ask(redis.set(key, fresh, { ex: STATE_TTL_SECONDS, nx: true }));
    return created ? fresh : ((await ask(redis.get<Store>(key))) ?? fresh);
  }

  const entry = readLocal(key);
  if (entry) {
    return JSON.parse(entry.json) as Store;
  }

  await assertNewCopyAllowed();
  const fresh = seedStore();
  writeLocal(key, fresh);
  return fresh;
}

async function replaceIfUnchanged(key: string, expectedVersion: number, state: Store): Promise<boolean> {
  const redis = getClient();
  if (redis) {
    const replaced = await ask(
      redis.eval(REPLACE_IF_UNCHANGED, [key], [String(expectedVersion), JSON.stringify(state), String(STATE_TTL_SECONDS)]),
    );
    return replaced === 1;
  }

  if (readLocal(key)?.version !== expectedVersion) {
    return false;
  }
  writeLocal(key, state);
  return true;
}

/**
 * Applies a change to the visitor's copy and stores it.
 *
 * Two actions of the same visitor can overlap (two approvals in a row, two tabs). The write only goes
 * through if nobody wrote since the read; otherwise the change is applied again on the newer copy, so
 * neither action is lost. `change` can therefore run more than once and must only touch the state it
 * receives. If it throws, or returns null because the target does not exist, nothing is stored.
 *
 * The Redis client sends a command again when the network drops. If the first one had arrived, the
 * second is refused, and applying the change again would do it twice. Each write carries its own id, so
 * the next read tells "someone else wrote" from "that was me".
 */
export async function updateState<T>(visitorId: string, change: (state: Store) => T): Promise<T> {
  const key = stateKey(visitorId);
  const versions = new Set<number>();
  let refused: { id: string; result: T } | null = null;

  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
    const state = await loadState(visitorId);
    if (refused && state.lastWriteId === refused.id) {
      return refused.result;
    }

    const readVersion = state.version;
    versions.add(readVersion);
    const result = change(state);
    if (result === null) {
      return result;
    }

    const id = crypto.randomUUID();
    state.version = readVersion + 1;
    state.lastWriteId = id;
    state.executionEvents.length = Math.min(state.executionEvents.length, MAX_EVENTS);
    if (await replaceIfUnchanged(key, readVersion, state)) {
      return result;
    }
    refused = { id, result };
  }

  // Refused every time, yet the copy never moved: nobody else is writing, the store is not saving. That
  // is a failure to report, not something the visitor did.
  if (versions.size === 1) {
    throw new Error("The demo store failed: it refused every write although nobody else wrote");
  }
  throw new DomainError("Too many changes at the same time. Try again.", 409);
}
