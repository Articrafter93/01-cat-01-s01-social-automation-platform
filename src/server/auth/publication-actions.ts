import { type EditorialAction, transitionRefusal } from "@/lib/publication-transitions";
import type { PublicationStatus, UserRole } from "@/lib/types";
import { getRequiredRole } from "@/server/auth/policy";
import { hasRole } from "@/server/auth/rbac";

export type PublicationAction = Exclude<EditorialAction, "edit-draft"> | "retry";
export type ActionState = { action: PublicationAction; blockedReason: string | null };

// Statuses where a retry is on the visitor's mind, even if the rule refuses it. There the button
// stays, disabled and with its reason; anywhere else it would only be noise.
const RETRY_CONTEXT: readonly PublicationStatus[] = ["failed", "partially_published", "processing"];

/** Whether to offer the editor of each draft: the same route map and the same rule as the API. */
export function canEditDrafts(role: UserRole, status: PublicationStatus): boolean {
  const required = getRequiredRole("/api/publications/id/drafts/channel", "PATCH");
  return required !== null && hasRole(role, required) && transitionRefusal("edit-draft", status) === null;
}

/**
 * The actions to offer to this role on a publication in this status. The role each action needs is
 * read from the route map the guards use, so the page never offers what the server would refuse.
 */
export function actionsFor(role: UserRole, status: PublicationStatus, retryBlockedReason: string | null): ActionState[] {
  const roleAllows = (action: PublicationAction) => {
    const required = getRequiredRole(`/api/publications/id/${action}`, "POST");
    return required !== null && hasRole(role, required);
  };

  const editorial = (["request-approval", "approve", "reject"] as const)
    .filter((action) => roleAllows(action) && transitionRefusal(action, status) === null)
    .map((action): ActionState => ({ action, blockedReason: null }));

  return roleAllows("retry") && RETRY_CONTEXT.includes(status)
    ? [...editorial, { action: "retry", blockedReason: retryBlockedReason }]
    : editorial;
}
