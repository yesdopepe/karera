"use client";

import { CvSections, type CvSectionsProps } from "../cv/cv-sections";

export function CvPanel(props: CvSectionsProps) {
  return <CvSections {...props} headingLevel={3} />;
}
