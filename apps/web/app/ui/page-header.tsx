"use client";

import { ArrowLeftIcon } from "lucide-react";
import Link from "next/link";
import { useContext, type ReactNode } from "react";

import { cn } from "@/lib/utils";

import { InPanel } from "./in-panel";
import { Description, HeaderRow } from "./layout-parts";

/** The one h1 of an account page, with the main action beside it. In a SidePanel it is smaller and has no way back of its own. */
export function PageHeader({ title, description, status, actions, back }: {
  title: ReactNode;
  description?: ReactNode;
  status?: ReactNode;
  actions?: ReactNode;
  back?: { href: string; label: string };
}) {
  const inPanel = useContext(InPanel);
  const Title = inPanel ? "h3" : "h1";
  return <header data-slot="page-header" className={cn("grid gap-1", inPanel ? "mb-4" : "mb-6")}>
    {back && !inPanel && <Link data-slot="page-back" href={back.href} prefetch={false}
      className="-mt-2.5 inline-flex min-h-11 w-fit items-center gap-1.5 text-[0.9375rem] font-medium text-muted-foreground hover:text-foreground">
      <ArrowLeftIcon data-slot="page-back-icon" aria-hidden="true" className="size-4" /> {back.label}
    </Link>}
    <HeaderRow actions={actions}>
      <Title data-slot="page-title" className={inPanel ? "text-xl leading-snug font-semibold tracking-[-0.01em]" : "text-[1.625rem] leading-tight font-medium tracking-[-0.025em] sm:text-[1.875rem]"}>{title}</Title>
      {status && <div data-slot="page-status" className="mt-2 flex flex-wrap gap-1.5">{status}</div>}
      {description && <Description>{description}</Description>}
    </HeaderRow>
  </header>;
}
