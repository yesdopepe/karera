import { Lexer, type Token, type Tokens } from "marked";
import { createContext, Fragment, useContext, type ReactNode } from "react";

import { VisuallyHidden } from "../visually-hidden";

const LinksAllowed = createContext(true);

const entities: Record<string, string> = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": "\"", "&#39;": "'", "&nbsp;": "\u00a0" };
const decode = (text: string) => text.replace(/&(?:amp|lt|gt|quot|#39|nbsp);/g, (entity) => entities[entity] ?? entity);

/** Only web and mail addresses become links. Anything else, such as javascript:, stays text. */
export function safeHref(href: string): string | null {
  try {
    const url = new URL(href);
    return ["http:", "https:", "mailto:"].includes(url.protocol) ? url.href : null;
  } catch {
    return null;
  }
}

function renderAll(tokens: readonly Token[] | undefined): ReactNode {
  return tokens?.map((token, index) => <Fragment key={index}>{render(token as Tokens.Generic)}</Fragment>);
}

function render(token: Tokens.Generic): ReactNode {
  switch (token.type) {
    case "space":
    case "def":
      return null;
    case "paragraph":
      return <p data-slot="md-p">{renderAll(token.tokens)}</p>;
    case "heading": {
      // The page and message headings are h1 and h2.
      const Heading = (token as Tokens.Heading).depth <= 2 ? "h3" : "h4";
      return <Heading data-slot="md-heading" className="mt-2 font-semibold first:mt-0">{renderAll(token.tokens)}</Heading>;
    }
    case "strong":
      return <strong className="font-semibold">{renderAll(token.tokens)}</strong>;
    case "em":
      return <em>{renderAll(token.tokens)}</em>;
    case "del":
      return <del>{renderAll(token.tokens)}</del>;
    case "codespan":
      return <code data-slot="md-code" className="rounded-sm bg-muted px-1.5 py-0.5 font-mono text-[0.875em]">{token.text as string}</code>;
    case "code":
      return <pre data-slot="md-pre" tabIndex={0} className="max-w-full overflow-x-auto rounded-lg bg-muted px-4 py-3 font-mono text-sm wrap-normal">{token.text as string}</pre>;
    case "br":
      return <br />;
    case "hr":
      return <hr data-slot="md-rule" className="border-t" />;
    case "blockquote":
      return <blockquote data-slot="md-quote" className="grid gap-2 border-l-2 pl-4 text-muted-foreground">{renderAll(token.tokens)}</blockquote>;
    case "list": {
      const list = token as Tokens.List;
      const items = list.items.map((item, index) => <li key={index} data-slot="md-item" className="*:mt-1 *:first:mt-0">{renderAll(item.tokens)}</li>);
      return list.ordered
        ? <ol data-slot="md-list" start={list.start === "" ? undefined : list.start} className="list-decimal space-y-1 pl-6">{items}</ol>
        : <ul data-slot="md-list" className="list-disc space-y-1 pl-6 marker:text-muted-foreground">{items}</ul>;
    }
    case "checkbox":
      return (token as Tokens.Checkbox).checked ? "☑ " : "☐ ";
    case "table": {
      const table = token as Tokens.Table;
      const align = (index: number) => ({ textAlign: table.align[index] ?? undefined });
      return <div data-slot="md-table" tabIndex={0} role="region" aria-label="Table" className="max-w-full overflow-x-auto rounded-xl border">
        <table data-slot="md-grid" className="w-full border-collapse text-[0.9375rem] wrap-normal">
          <thead><tr>{table.header.map((cell, index) => <th key={index} data-slot="md-cell" scope="col" style={align(index)} className="bg-muted px-3 py-2 text-left font-medium">{renderAll(cell.tokens)}</th>)}</tr></thead>
          <tbody>{table.rows.map((row, line) => <tr key={line}>{row.map((cell, index) => <td key={index} data-slot="md-cell" style={align(index)} className="border-t px-3 py-2 align-top">{renderAll(cell.tokens)}</td>)}</tr>)}</tbody>
        </table>
      </div>;
    }
    case "link":
      return <SafeLink href={(token as Tokens.Link).href} label={(token as Tokens.Link).text}>{renderAll(token.tokens)}</SafeLink>;
    case "image": {
      // Loading a picture would tell its server that this person read the message.
      const image = token as Tokens.Image;
      return <SafeLink href={image.href} label={image.text}>{decode(image.text) || "Image"}</SafeLink>;
    }
    case "text":
      return token.tokens ? renderAll(token.tokens) : decode(token.text as string);
    case "escape":
      return token.text as string;
    default:
      // Raw HTML is shown as the characters it is made of, never run.
      return token.raw;
  }
}

function SafeLink({ href, label, children }: { href: string; label: string; children: ReactNode }) {
  const allowed = useContext(LinksAllowed);
  const safe = safeHref(href);
  if (!safe) return children;
  // The address stays readable, so a harmless name cannot hide where it leads.
  if (!allowed) return <>{children}{href === label || href === `mailto:${label}` || href === `http://${label}` ? null : ` (${href})`}</>;
  return <a data-slot="md-link" href={safe} target="_blank" rel="noopener noreferrer nofollow" className="text-primary underline underline-offset-3">
    {children}<VisuallyHidden> (opens in a new tab)</VisuallyHidden>
  </a>;
}

/**
 * Markdown as React elements. No HTML string is ever built, so none can be injected.
 * `links={false}` writes addresses as plain text. Use it for text a model wrote: a page it
 * has read could make it write a link that carries private details away with one click.
 */
export function Markdown({ text, links = true }: { text: string; links?: boolean }) {
  return <LinksAllowed value={links}><div data-slot="markdown" className="grid min-w-0 gap-3.5 wrap-anywhere *:min-w-0">{renderAll(new Lexer({ gfm: true }).lex(text))}</div></LinksAllowed>;
}
