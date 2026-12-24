"use client";

import { Section } from "@/app/ui";

import { withdrawApplicationContact } from "../../application-preview/profile/actions";
import type { ApprovedApplicationContact } from "../../application-preview/profile/contact-schema";
import { ProfileForm } from "../../application-preview/profile/profile-form";
import { CvSections, type CvSectionsProps } from "../../cv/cv-sections";
import { RemoveDetails } from "./remove-details";

export function CvAndDetails({ contact, allowExpectedYear, ...sections }: CvSectionsProps & {
  contact: ApprovedApplicationContact | null; allowExpectedYear: boolean;
}) {
  return <CvSections {...sections}>{(cv) =>
    <Section id="details" title="Details for applications"
      description="Karera fills these into application forms it prepares. You review every form before it is submitted.">
      <ProfileForm key={contact?.approvedAt ?? "empty"} approvedContact={contact?.contact ?? null} allowExpectedYear={allowExpectedYear} cv={cv} />
      {contact && <RemoveDetails action={withdrawApplicationContact} />}
    </Section>}
  </CvSections>;
}
