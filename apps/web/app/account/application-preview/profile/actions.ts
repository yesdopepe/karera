"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";

import { approvedContactSchema, contactDraftSchema } from "./contact-schema";
import { removeApprovedApplicationContact, writeApprovedApplicationContact } from "./persistence";

export type ProfileActionState = { status: "idle" | "error" | "saved" | "withdrawn"; message: string };

const profilePath = "/account/application-preview/profile";

export async function saveApplicationContact(_previous: ProfileActionState, formData: FormData): Promise<ProfileActionState> {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  if (formData.get("consent") !== "approve-contact-reuse") {
    return { status: "error", message: "Check the approval box to save these details for future application previews." };
  }

  const contact = contactDraftSchema.safeParse({
    firstName: formData.get("firstName"), lastName: formData.get("lastName"),
    email: formData.get("email"), phone: formData.get("phone"),
    portfolioUrl: formData.get("portfolioUrl") ?? "",
    linkedinUrl: formData.get("linkedinUrl") ?? "",
    residenceCountry: formData.get("residenceCountry") ?? "",
    earliestStartDate: formData.get("earliestStartDate") ?? "",
  });
  if (!contact.success) {
    return { status: "error", message: "Check email, phone, public HTTPS links, country of residence and start date, or leave those fields blank." };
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
  revalidatePath("/account/application-preview/greenhouse/[jobId]", "page");
  return { status: "saved", message: "Approved details saved. Karera can now suggest them on future Greenhouse previews." };
}

export async function withdrawApplicationContact(): Promise<void> {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");

  await removeApprovedApplicationContact(db, session.user.id);
  revalidatePath(profilePath);
  revalidatePath("/account/application-preview/greenhouse/[jobId]", "page");
  redirect(profilePath);
}
