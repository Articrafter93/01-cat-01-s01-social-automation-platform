// The visitor id is a random UUID: it says nothing about the person or the demo role, and it cannot
// be guessed. proxy.ts issues it and server/demo/visitor.ts reads it.
export const VISITOR_COOKIE = "sap-visitor";
export const VISITOR_COOKIE_MAX_AGE_SECONDS = 60 * 60 * 24;

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

// Anything that is not one of our ids is ignored, so a cookie can never choose an arbitrary store key.
export function isVisitorId(value: string | undefined): value is string {
  return value !== undefined && UUID_V4.test(value);
}

export function createVisitorId(): string {
  return crypto.randomUUID();
}
