import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { ActivityStep, ApprovalCard, AssistantMessage, QuestionChoices, SourceLink, UserMessage } from ".";

const nothing = () => {};

describe("chat messages", () => {
  it("shows what the person typed as text, not Markdown or HTML", () => {
    const html = renderToStaticMarkup(<UserMessage text={"**a** <b>x</b>"} />);
    expect(html).toContain("**a** &lt;b&gt;x&lt;/b&gt;");
  });

  it("marks a reply busy only while it is being written", () => {
    expect(renderToStaticMarkup(<AssistantMessage text="Hi" streaming />)).toContain('aria-busy="true"');
    expect(renderToStaticMarkup(<AssistantMessage text="Hi" />)).not.toContain("aria-busy");
  });

  it("says the state of a step in words, not only with an icon", () => {
    expect(renderToStaticMarkup(<ActivityStep state="failed" label="Opened the form" />)).toContain("Failed: ");
    expect(renderToStaticMarkup(<ActivityStep state="running" label="Opened the form" />)).toContain("In progress: ");
  });

  it("names an approval by its title and says what has been sent", () => {
    const html = renderToStaticMarkup(<ApprovalCard status="Waiting for you" title="3 emails">Nothing has been sent.</ApprovalCard>);
    const id = /aria-labelledby="([^"]+)"/.exec(html)?.[1];
    expect(html).toMatch(new RegExp(`<h3 id="${id}"[^>]*>3 emails</h3>`));
    expect(html).toContain("Nothing has been sent.");
  });

  it("locks the other answers once one is saved", () => {
    const choices = [{ id: "a", label: "A" }, { id: "b", label: "B" }];
    const open = renderToStaticMarkup(<QuestionChoices question="Which?" choices={choices} onChoose={nothing} />);
    const saved = renderToStaticMarkup(<QuestionChoices question="Which?" choices={choices} chosen="b" onChoose={nothing} />);
    expect(open).not.toContain("aria-disabled");
    expect(open).not.toContain("aria-pressed");
    expect(saved.match(/aria-disabled="true"/g)).toHaveLength(2);
    expect(saved.match(/aria-pressed="true"/g)).toHaveLength(1);
  });

  it("opens an outside source safely", () => {
    expect(renderToStaticMarkup(<SourceLink href="https://example.com">Blog</SourceLink>)).toContain('rel="noopener noreferrer"');
  });
});
