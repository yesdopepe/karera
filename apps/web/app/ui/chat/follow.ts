/** How close to the end, in pixels, still counts as reading the newest message. */
const nearEnd = 48;

export type ScrollPosition = { top: number; height: number; view: number };

export function isAtEnd({ top, height, view }: ScrollPosition) {
  return height - top - view <= nearEnd;
}

/**
 * Whether the thread should keep following new text after a scroll event.
 * Only a move upwards stops it. Text can arrive between our own scroll and its
 * event, which looks like "not at the end" although nobody scrolled.
 */
export function followAfterScroll(following: boolean, previousTop: number, position: ScrollPosition) {
  if (isAtEnd(position)) return true;
  return following && position.top >= previousTop;
}
