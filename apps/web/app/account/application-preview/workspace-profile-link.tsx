"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import type { ReactNode } from "react";

import { profileFromReview } from "../assistant/profile-journey";

export function WorkspaceProfileLink({ work, children }: { work: boolean; children: ReactNode }) {
  const href = profileFromReview(useSearchParams(), work);
  return <Link href={href} prefetch={false} target="_blank" rel="noopener noreferrer">{children} (new tab)</Link>;
}
