/** What had focus before an overlay opened. For a menu item that is about to go away, the menu's button. */
export function currentFocus(): HTMLElement | null {
  const active = document.activeElement;
  if (!(active instanceof HTMLElement) || active === document.body) return null;
  const menuButton = active.closest("[role=menu]")?.getAttribute("aria-labelledby");
  return menuButton ? document.getElementById(menuButton) : active;
}

/** Gives focus back, or puts it in the message box when the opener has gone. */
export function returnFocus(opener: HTMLElement | null) {
  const target = opener?.isConnected ? opener : document.querySelector<HTMLElement>("[data-slot=composer-input]");
  target?.focus();
}
