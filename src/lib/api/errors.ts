/**
 * Error whose message is safe to surface to the client (intentional,
 * user-facing validation/domain messages). Any other thrown error is treated
 * as unexpected and is never echoed back verbatim, to avoid leaking internal
 * details (e.g. database driver messages) in API responses.
 *
 * A page cannot send the message to the browser: in production Next.js replaces it and passes only the
 * digest on. So the digest says that this was a refusal, and which one.
 */
export class DomainError extends Error {
  readonly status: number;
  readonly digest: string;

  constructor(message: string, status = 400) {
    super(message);
    this.name = "DomainError";
    this.status = status;
    this.digest = `${REFUSAL}${status}`;
  }
}

const REFUSAL = "refused-";

export const TOO_MANY_REQUESTS = `${REFUSAL}429`;

/** Whether the app refused on purpose. By digest, because each bundle has its own copy of the class. */
export function isRefusal(error: unknown): boolean {
  const digest = (error as { digest?: unknown } | null)?.digest;
  return typeof digest === "string" && digest.startsWith(REFUSAL);
}
