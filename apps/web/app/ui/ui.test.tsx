import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { Button, Checkbox, LinkButton, Notice, RecordItem, Select, TextField } from ".";

const attribute = (html: string, name: string) => new RegExp(`${name}="([^"]*)"`).exec(html)?.[1];

describe("form fields", () => {
  it("ties the label, hint, error and any extra description to the control", () => {
    const html = renderToStaticMarkup(<TextField label="Email" hint="Work address" error="Enter an email." aria-describedby="extra" />);
    const input = /<input[^>]*>/.exec(html)?.[0] ?? "";
    const id = attribute(input, "id");
    expect(html).toContain(`<label for="${id}"`);
    expect(attribute(input, "aria-describedby")).toBe(`extra ${id}-hint ${id}-error`);
    expect(attribute(input, "aria-invalid")).toBe("true");
    expect(html).toContain(`id="${id}-hint"`);
    expect(html).toContain(`id="${id}-error"`);
  });

  it("does not mark a valid control invalid or point at missing text", () => {
    const html = renderToStaticMarkup(<Select label="Mode" options={[{ value: "a", label: "Any" }]} />);
    expect(html).not.toContain('aria-invalid="');
    expect(html).not.toContain('aria-describedby="');
  });

  it("keeps a checkbox a checkbox", () => {
    expect(renderToStaticMarkup(<Checkbox label="Agree" />)).toContain('type="checkbox"');
  });
});

describe("actions and messages", () => {
  it("does not submit a form by accident", () => {
    expect(renderToStaticMarkup(<Button>Close</Button>)).toContain('type="button"');
  });

  it("keeps a pending button focusable but marks it unavailable", () => {
    const html = renderToStaticMarkup(<Button pending pendingLabel="Saving…">Save</Button>);
    expect(html).toContain('aria-disabled="true"');
    expect(html).not.toContain(' disabled=""');
    expect(html).toContain("Saving…");
  });

  it("opens other sites safely and says so", () => {
    const html = renderToStaticMarkup(<LinkButton external href="https://example.com">Posting</LinkButton>);
    expect(html).toContain('rel="noopener noreferrer"');
    expect(html).toContain("opens in a new tab");
  });

  it("announces only live messages, and errors with priority", () => {
    expect(renderToStaticMarkup(<Notice tone="danger">x</Notice>)).not.toContain("role=");
    expect(renderToStaticMarkup(<Notice tone="danger" live>x</Notice>)).toContain('role="alert"');
    expect(renderToStaticMarkup(<Notice live>x</Notice>)).toContain('role="status"');
  });

  it("marks only the current record", () => {
    expect(renderToStaticMarkup(<RecordItem title="A" />)).not.toContain("aria-current");
    expect(renderToStaticMarkup(<RecordItem title="A" current />)).toContain('aria-current="true"');
  });
});
