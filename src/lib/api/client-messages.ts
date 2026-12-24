/** What to show when a call to the API fails. The API's own words are fine, except for an unexpected error. */
export function failureMessage(status: number, apiMessage: string | undefined, fallback: string): string {
  if (status >= 500) {
    return "Something went wrong on our side and this may not have been saved. Wait a moment, and check before trying again.";
  }
  return apiMessage ?? fallback;
}

// The network can drop after the server has saved: asking for a second try here would create it twice.
export const ANSWER_LOST = "The answer did not arrive, so the task may already exist. Check History before trying again.";

/** The same for the call that creates a publication. A success that cannot be read counts as a lost answer. */
export function creationFailureMessage(status: number, apiMessage: string | undefined): string {
  return status < 400 ? ANSWER_LOST : failureMessage(status, apiMessage, "Could not create the task.");
}
