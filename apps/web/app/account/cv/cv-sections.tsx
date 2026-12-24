"use client";

import { useState, type ReactNode } from "react";

import { Notice, Section } from "@/app/ui";
import type { CandidateFact } from "@/server/research/facts";

import { ResumeSettings } from "../application-preview/profile/resume/resume-settings";
import { CvFacts } from "./cv-facts";
import type { SavedCv } from "./saved-cv";

export type CvSectionsProps = {
  resume: SavedCv | null | "unavailable"; facts: CandidateFact[]; personName: string; canSuggest: boolean;
};

/** The CV file and the facts taken from it. A file saved in the first part is used at once by the parts below. */
export function CvSections({ resume, facts, personName, canSuggest, headingLevel, children }: CvSectionsProps & {
  headingLevel?: 2 | 3; children?: (cv: SavedCv | null) => ReactNode;
}) {
  const [cv, setCv] = useState(resume === "unavailable" ? null : resume);
  return <>
    <Section id="cv-file" title="CV file" headingLevel={headingLevel}>
      {resume === "unavailable"
        ? <Notice tone="warning">Your saved CV could not be loaded. Reload the page to try again.</Notice>
        : <ResumeSettings initial={resume} onChange={setCv} />}
    </Section>
    <Section id="work-facts" title="Facts about your work" headingLevel={headingLevel}
      description="Karera uses these to rank jobs, and to write about you in emails and form answers.">
      <CvFacts initial={facts} cv={cv} personName={personName} canSuggest={canSuggest} />
    </Section>
    {children?.(cv)}
  </>;
}
