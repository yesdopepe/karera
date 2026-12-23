import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Markdown, safeHref } from "./markdown";

const html = (text: string) => renderToStaticMarkup(<Markdown text={text} />);

describe("reply Markdown", () => {
  it("shows raw HTML as text", () => {
    const block = html("<script>alert(1)</script>");
    const inline = html("Hello <img src=x onerror=alert(1)> there");
    expect(block).not.toContain("<script");
    expect(block).toContain("&lt;script&gt;");
    expect(inline).not.toContain("<img");
    expect(inline).toContain("&lt;img src=x onerror=alert(1)&gt;");
  });

  it.each(["javascript:alert(1)", "JaVaScRiPt:alert(1)", "java\nscript:alert(1)", "data:text/html,x", "vbscript:x", "file:///etc/passwd", "//example.com", "/account/settings", "not a link"])("does not link to %j", (href) => {
    expect(safeHref(href)).toBeNull();
  });

  it("keeps the words of an unsafe link but drops the link", () => {
    const result = html("[open](javascript:alert(1))");
    expect(result).toContain("open");
    expect(result).not.toContain("<a");
  });

  it("opens web links in a new tab without passing on the page", () => {
    const result = html("[the post](https://example.com/jobs)");
    expect(result).toContain('href="https://example.com/jobs"');
    expect(result).toContain('rel="noopener noreferrer nofollow"');
    expect(result).toContain("opens in a new tab");
  });

  it("never loads a picture, which would report that the message was read", () => {
    const result = html("![logo](https://tracker.example/p.png)");
    expect(result).not.toContain("<img");
    expect(result).toContain(">logo<");
  });

  it("renders lists, tables, code and entities", () => {
    expect(html("3. c\n4. d")).toContain('start="3"');
    expect(html("| a |\n| --- |\n| 1 |")).toMatch(/<th[^>]*scope="col"[^>]*>a<\/th>.*<td[^>]*>1<\/td>/);
    expect(html("```\n<b>\n```")).toContain("&lt;b&gt;");
    expect(html("R&amp;D")).toContain("R&amp;D");
    expect(html("R&amp;D")).not.toContain("&amp;amp;");
  });

  it("survives every cut point of a reply that is still streaming", () => {
    const text = "# T\n\n**b** [l](https://example.com) `c`\n\n- a\n  - b\n\n| a | b |\n|---|---|\n| 1 | 2 |\n\n```js\nx\n```\n<div>";
    for (let end = 0; end <= text.length; end += 1) expect(() => html(text.slice(0, end))).not.toThrow();
  });
});
