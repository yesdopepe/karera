type KeyPress = { key: string; shiftKey: boolean; ctrlKey: boolean; metaKey: boolean; altKey: boolean; isComposing: boolean; keyCode: number };

/** Enter sends. Shift+Enter makes a new line. Enter that confirms a composed character does neither. */
export function sendsMessage(event: KeyPress) {
  // Safari ends composition before the keydown, but still reports keyCode 229.
  const composing = event.isComposing || event.keyCode === 229;
  return event.key === "Enter" && !composing && !event.shiftKey && !event.altKey;
}
