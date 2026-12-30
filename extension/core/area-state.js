// How an area's confirmed state follows from what is seen. Pure functions.
//
// A look is { state, number }. The state is 'idle' (icon without badge), 'badge' or 'lost'
// (icon not found); the number is what the badge shows, or null if none could be read.

/** How long after a look that shows a change the confirming second look is taken. */
export const CONFIRM_DELAY_MS = 1000;

/** Whether two looks show the same: the same state and, for a badge, the same number. */
export function sameLook(a, b) {
  return Boolean(a && b) && a.state === b.state && (a.state !== 'badge' || a.number === b.number);
}

/**
 * The look that counts after a change was seen and looked at a second time. The change
 * counts only when both looks agree; one odd frame, such as a window being dragged across
 * the Dock, leaves things as they were.
 */
export function settle(confirmed, first, second) {
  return sameLook(first, second) ? second : confirmed;
}
