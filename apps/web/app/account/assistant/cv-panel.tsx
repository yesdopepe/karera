"use client";

import type { ComponentProps } from "react";

import { Section } from "@/app/ui";

import { WorkFactsReview } from "../application-preview/profile/cv/work-facts-review";
import { ResumeSettings } from "../application-preview/profile/resume/resume-settings";

type CvPanelProps = { resume: ComponentProps<typeof ResumeSettings>["initial"]; facts: ComponentProps<typeof WorkFactsReview>["approved"] };

export function CvPanel({ resume, facts }: CvPanelProps) {
  return <>
    <Section id="cv-file" title="CV file" headingLevel={3}><ResumeSettings initial={resume} /></Section>
    <Section id="work-facts" title="Work facts from your CV" headingLevel={3} description="Short facts Karera may use in answers and messages. Only the ones you approve are saved.">
      <WorkFactsReview approved={facts} />
    </Section>
  </>;
}
