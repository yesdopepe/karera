"use client";

import type { ReactNode } from "react";

import { VisuallyHidden } from "../visually-hidden";

const chip = "inline rounded-sm bg-soft box-decoration-clone px-1.75 py-0.5 text-left text-[0.8125rem] leading-normal text-primary wrap-anywhere underline-offset-3 hover:underline";

/** Where a fact came from, right after the fact. `href` is another site; `onOpen` shows a source inside Karera. */
export function SourceLink({ children, ...target }: { children: ReactNode } & ({ href: string } | { onOpen: () => void })) {
  const label = <><VisuallyHidden>Source: </VisuallyHidden>{children}</>;
  if ("href" in target) {
    return <a data-slot="source" href={target.href} target="_blank" rel="noopener noreferrer" className={chip}>
      {label}<VisuallyHidden> (opens in a new tab)</VisuallyHidden>
    </a>;
  }
  return <button type="button" data-slot="source" onClick={target.onOpen} className={chip}>{label}</button>;
}
