import type { Page } from "@playwright/test";

/** What a person would notice before reading a word: sideways scrolling, cut text and controls too small to press. */
export function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const problems: string[] = [];
    const name = (element: Element) => {
      const text = (element.getAttribute("aria-label") ?? element.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 50);
      return `<${element.tagName.toLowerCase()}> "${text}"`;
    };
    const root = document.documentElement;
    if (root.scrollWidth > root.clientWidth) {
      const widest = [...document.body.querySelectorAll("*")].filter((element) => element.getBoundingClientRect().right > root.clientWidth + 1).at(-1);
      problems.push(`The page scrolls sideways by ${root.scrollWidth - root.clientWidth}px${widest ? ", because of " + name(widest) : ""}`);
    }
    const shown = (element: Element) => {
      const box = element.getBoundingClientRect();
      // Text for screen readers only is one pixel large on purpose, and a skip link waits outside the page.
      return box.width > 2 && box.height > 2 && box.bottom > 0 && box.right > 0 && element.checkVisibility({ opacityProperty: true, visibilityProperty: true });
    };
    const ownText = (element: Element) => [...element.childNodes].some((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim());

    for (const element of document.body.querySelectorAll<HTMLElement>("*")) {
      if (!ownText(element) || !shown(element) || element.closest("svg, script, style, noscript")) continue;
      const style = getComputedStyle(element);
      const hides = (value: string) => value === "hidden" || value === "clip";
      const cutSideways = hides(style.overflowX) && element.scrollWidth > element.clientWidth + 1;
      const cutBelow = hides(style.overflowY) && element.scrollHeight > element.clientHeight + 3;
      // Shortening with dots is fine when the whole text can still be reached.
      const reachable = element.title || element.closest("[title], [aria-label]");
      if ((cutSideways && !(style.textOverflow === "ellipsis" && reachable)) || (cutBelow && !reachable)) problems.push(`Cut text in ${name(element)}`);
    }

    // Lines of text drawn over each other. Layers such as a dialog may cover the page, so only text in the same layer counts.
    const layer = (element: Element | null): Element | null => {
      for (let at = element; at; at = at.parentElement) if (["fixed", "sticky"].includes(getComputedStyle(at).position) || at.matches("dialog, [role=dialog]")) return at;
      return null;
    };
    // A line that has scrolled out of its list is not drawn, although it still has a place.
    const drawn = (box: DOMRect, element: Element) => {
      for (let at = element.parentElement; at && at !== document.body; at = at.parentElement) {
        if (getComputedStyle(at).overflowY === "visible") continue;
        const frame = at.getBoundingClientRect();
        if (box.bottom <= frame.top + 2 || box.top >= frame.bottom - 2) return false;
      }
      return true;
    };
    const lines = [...document.body.querySelectorAll<HTMLElement>("*")].filter((element) => ownText(element) && shown(element) && !element.closest("svg, script, style, noscript")).flatMap((element) =>
      [...element.childNodes].filter((node) => node.nodeType === Node.TEXT_NODE && node.textContent?.trim()).flatMap((node) => {
        const range = document.createRange();
        range.selectNodeContents(node);
        return [...range.getClientRects()].filter((box) => box.width > 2 && box.height > 2 && drawn(box, element)).map((box) => ({ element, node, box, layer: layer(element) }));
      }));
    lines.forEach((one, index) => {
      for (const other of lines.slice(index + 1)) {
        if (one.node === other.node || one.layer !== other.layer) continue;
        const across = Math.min(one.box.right, other.box.right) - Math.max(one.box.left, other.box.left);
        const down = Math.min(one.box.bottom, other.box.bottom) - Math.max(one.box.top, other.box.top);
        if (across > 2 && down > Math.min(one.box.height, other.box.height) * .3) problems.push(`Text of ${name(one.element)} lies on ${name(other.element)}`);
      }
    });

    // A short menu that asks to be a row, but whose entries stand below each other although they would fit.
    for (const menu of document.body.querySelectorAll<HTMLElement>("main nav ul, main [role=tablist]")) {
      const entries = [...menu.children].filter(shown);
      const [first, second] = entries.map((entry) => entry.getBoundingClientRect());
      const room = [...menu.querySelectorAll<HTMLElement>(":scope a, :scope [role=tab]")].slice(0, 2).map((link) => {
        const text = document.createRange();
        text.selectNodeContents(link);
        return text.getBoundingClientRect().width + 32;
      });
      if (first && second && second.top >= first.bottom - 1 && room.length === 2 && room[0]! + room[1]! < menu.clientWidth * .6) problems.push(`Stacked entries in ${name(menu)}`);
    }

    const pressable = "a[href], button, input:not([type=hidden]), select, textarea, summary, [role=button], [role=tab], [role=switch], [role=menuitem]";
    for (const element of document.body.querySelectorAll<HTMLElement>(pressable)) {
      if (!shown(element) || element.matches(":disabled")) continue;
      // A link inside a sentence is as tall as its line. Making it taller would tear the text apart.
      const inSentence = element.matches("a") && getComputedStyle(element).display === "inline" && element.parentElement !== null
        && (element.parentElement.textContent ?? "").trim().length > (element.textContent ?? "").trim().length + 3;
      if (inSentence) continue;
      // A label carries the press to its control.
      const areas = [element, ...((element as HTMLInputElement).labels ?? [])];
      const boxes = areas.map((area) => area.getBoundingClientRect());
      const [width, height] = [Math.max(...boxes.map((box) => box.width)), Math.max(...boxes.map((box) => box.height))];
      if (width >= 43.5 && height >= 43.5) continue;
      // The area can be larger than the box, for example when a link covers its whole row. So press around it.
      element.scrollIntoView({ block: "center", behavior: "instant" });
      const box = element.getBoundingClientRect();
      const [x, y] = [box.left + box.width / 2, box.top + box.height / 2];
      const hits = (dx: number, dy: number) => {
        const hit = document.elementFromPoint(x + dx, y + dy);
        return hit !== null && areas.some((area) => area.contains(hit));
      };
      const reach = (sideways: boolean) => {
        let size = 0;
        for (const way of [-1, 1]) for (let step = 0; step <= 44 && hits(sideways ? way * step : 0, sideways ? 0 : way * step); step += 1) size += 1;
        return size;
      };
      if ((width < 43.5 && reach(true) < 44) || (height < 43.5 && reach(false) < 44)) problems.push(`Only ${Math.round(width)}x${Math.round(height)}px to press on ${name(element)}`);
    }
    window.scrollTo(0, 0);
    return [...new Set(problems)];
  });
}
