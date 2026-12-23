export const ANNOUNCER_ID = "announcer";

/** Says something to screen readers through the page's live region, which outlives any card. */
export function announce(message: string) {
  const region = document.getElementById(ANNOUNCER_ID);
  if (region) {
    region.textContent = message;
  }
}
