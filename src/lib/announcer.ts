export const ANNOUNCER_ID = "announcer";

const SHOWN_FOR_MS = 8_000;
const BLANK_FOR_MS = 100;
let timer: ReturnType<typeof setTimeout> | undefined;

/**
 * Says something through the page's live region, which outlives any card. Screen readers always get it, and
 * a page can also show it. The region goes blank first, so two approvals in a row are two messages and not
 * one that never changed.
 */
export function announce(message: string) {
  const region = document.getElementById(ANNOUNCER_ID);
  if (region) {
    clearTimeout(timer);
    region.textContent = "";
    timer = setTimeout(() => {
      region.textContent = message;
      timer = setTimeout(() => (region.textContent = ""), SHOWN_FOR_MS);
    }, BLANK_FOR_MS);
  }
}
