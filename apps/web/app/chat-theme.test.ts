import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const css = readFileSync(new URL("./chat-theme.css", import.meta.url), "utf8");

function tokens(selector: string) {
  const start = css.indexOf(selector);
  const block = css.slice(css.indexOf("{", start) + 1, css.indexOf("}", start));
  return Object.fromEntries([...block.matchAll(/(--kc-[a-z-]+):\s*([^;]+);/g)].map(([, name, value]) => [name, value]));
}

const light = tokens(":root {");
const dark = tokens(':root[data-karera-theme="dark"] {');
const system = tokens(":root:not([data-karera-theme]) {");

function luminance(hex = "") {
  const channels = /^#([\da-f]{2})([\da-f]{2})([\da-f]{2})$/i.exec(hex)?.slice(1).map((part) => parseInt(part, 16) / 255);
  if (!channels) throw new Error(`Not an opaque colour: ${hex}`);
  const [red = 0, green = 0, blue = 0] = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

function contrast(first?: string, second?: string) {
  const [high = 0, low = 0] = [luminance(first), luminance(second)].sort((a, b) => b - a);
  return (high + 0.05) / (low + 0.05);
}

const text: [ink: string, backgrounds: string[]][] = [
  ["--kc-text", ["--kc-paper", "--kc-rail", "--kc-tint", "--kc-hover", "--kc-active", "--kc-soft", "--kc-field", "--kc-warn-bg", "--kc-error-bg"]],
  ["--kc-sub", ["--kc-paper", "--kc-rail", "--kc-tint", "--kc-hover", "--kc-soft", "--kc-field"]],
  ["--kc-accent", ["--kc-paper", "--kc-rail", "--kc-tint", "--kc-hover", "--kc-active", "--kc-soft", "--kc-draft"]],
  ["--kc-primary-ink", ["--kc-accent", "--kc-primary-hover"]],
  ["--kc-error", ["--kc-paper", "--kc-error-bg"]],
  ["--kc-warn", ["--kc-paper", "--kc-warn-bg"]],
  ["--kc-signal", ["--kc-paper"]],
  ["--kc-disabled-ink", ["--kc-disabled"]],
];

describe("palette", () => {
  it("is the same dark palette for the system setting and the dark choice", () => {
    expect(Object.keys(dark).length).toBeGreaterThan(20);
    expect(system).toEqual(dark);
  });

  it("gives every dark token a light value", () => {
    expect(Object.keys(light)).toEqual(expect.arrayContaining(Object.keys(dark)));
  });

  describe.each([["light", light], ["dark", dark]] as const)("%s", (_name, theme) => {
    it.each(text.flatMap(([ink, backgrounds]) => backgrounds.map((background) => [ink, background])))("%s is readable on %s", (ink, background) => {
      expect(contrast(theme[ink!], theme[background!])).toBeGreaterThanOrEqual(4.5);
    });

    it.each(["--kc-control", "--kc-focus", "--kc-dot"])("%s stands out from the page", (token) => {
      expect(contrast(theme[token], theme["--kc-paper"])).toBeGreaterThanOrEqual(3);
      expect(contrast(theme[token], theme["--kc-rail"])).toBeGreaterThanOrEqual(3);
    });
  });
});
