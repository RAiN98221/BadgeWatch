// How an area's confirmed state follows from what is seen. Pure functions.
//
// A state is 'idle' (icon without badge), 'badge' or 'lost' (icon not found).

/** How long after a look that shows a change the confirming second look is taken. */
export const CONFIRM_DELAY_MS = 1000;

/**
 * The state after a change was seen and looked at a second time. The change counts only
 * when both looks agree; one odd frame, such as a window being dragged across the Dock,
 * leaves the state as it was.
 */
export function settle(confirmed, first, second) {
  return first === second ? second : confirmed;
}
