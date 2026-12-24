/** What had focus before an overlay opened. For a menu item that is about to go away, the menu's button. */
export function currentFocus(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menuButton = active.closest("[role=menu]")?.getAttribute("aria-labelledby");
  return menuButton ? document.getElementById(menuButton) : active;
}

/** Nothing has focus, or something that was just hidden still does: browsers take it away a moment later. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return !active || active === document.body || !active.getClientRects().length;
}

/** Gives focus back, or puts it in the message box when the opener has gone. */
export function returnFocus(opener: HTMLElement | null) {
  const target = opener?.isConnected ? opener : document.querySelector<HTMLElement>("[data-slot=composer-input]");
  if (!target) return;
  target.focus();
  // On a small screen the page behind a panel is hidden for a few frames more, and nothing hidden can take focus.
  let frames = 30;
  const again = () => {
    if (document.activeElement === target || !focusIsLost() || !target.isConnected) return;
    target.focus();
    if (frames-- > 0) requestAnimationFrame(again);
  };
  requestAnimationFrame(again);
}
