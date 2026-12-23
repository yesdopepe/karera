"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";

import { approvedContactSchema, contactDraftSchema, expectedYearWritesEnabled } from "./contact-schema";
import { removeApprovedApplicationContact, writeApprovedApplicationContact } from "./persistence";

export type ProfileActionState = { status: "idle" | "error" | "saved" | "withdrawn"; message: string };

const profilePath = "/account/application-preview/profile";

export async function saveApplicationContact(_previous: ProfileActionState, formData: FormData): Promise<ProfileActionState> {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  if (formData.get("consent") !== "approve-contact-reuse") {
    return { status: "error", message: "Tick the box to let Karera reuse these details." };
  }

  const expectedYear = formData.get("expectedBachelorGraduationYear");
  if (typeof expectedYear === "string" && expectedYear.trim() && !expectedYearWritesEnabled()) {
    return { status: "error", message: "Expected graduation years cannot be saved here." };
  }
  const contact = contactDraftSchema.safeParse({
    ...(expectedYear ? { expectedBachelorGraduationYear: expectedYear } : {}),
    firstName: formData.get("firstName"), lastName: formData.get("lastName"),
    email: formData.get("email"), phone: formData.get("phone"),
    preferredName: formData.get("preferredName") ?? "",
    city: formData.get("city") ?? "",
    githubUrl: formData.get("githubUrl") ?? "",
    portfolioUrl: formData.get("portfolioUrl") ?? "",
    linkedinUrl: formData.get("linkedinUrl") ?? "",
    residenceCountry: formData.get("residenceCountry") ?? "",
    earliestStartDate: formData.get("earliestStartDate") ?? "",
    currentEmployer: formData.get("currentEmployer") ?? "",
    bachelorUniversity: formData.get("bachelorUniversity") ?? "",
    bachelorMajor: formData.get("bachelorMajor") ?? "",
    bachelorGraduationYear: formData.get("bachelorGraduationYear") ?? "",
  });
  if (!contact.success) {
    return { status: "error", message: expectedYearWritesEnabled()
      ? "Check your details. Use either completed bachelor’s details or a four-digit expected year from this year through ten years ahead, not both."
      : "Check your details. Only enter education for a completed bachelor’s degree." };
  }

  const approved = approvedContactSchema.safeParse({ v: 1, approvedAt: new Date().toISOString(), contact: contact.data });
  if (!approved.success) {
    return { status: "error", message: "Enter at least one reusable detail, or remove already approved details below." };
  }

  try {
    await writeApprovedApplicationContact(db, session.user.id, approved.data);
  } catch {
    return { status: "error", message: "Could not save your approved details. Try again." };
  }

  revalidatePath(profilePath);
  revalidatePath("/account/assistant");
  revalidatePath("/account/settings/profile");
  revalidatePath("/account/application-preview/greenhouse/[jobId]", "page");
  revalidatePath("/account/application-preview/lever/[board]/[jobId]", "page");
  return { status: "saved", message: "Details saved. Karera fills them into the next form it prepares." };
}

export async function withdrawApplicationContact(embedded: boolean): Promise<void> {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  await removeApprovedApplicationContact(db, session.user.id);
  revalidatePath(profilePath);
  revalidatePath("/account/assistant");
  revalidatePath("/account/settings/profile");
  revalidatePath("/account/application-preview/greenhouse/[jobId]", "page");
  revalidatePath("/account/application-preview/lever/[board]/[jobId]", "page");
  redirect(embedded === true ? "/account/settings/profile" : profilePath);
}
