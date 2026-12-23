"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { getServerSession } from "@/server/auth/session";

import { approvedCvFactsSchema } from "./facts";
import { removeApprovedCvFacts, writeApprovedCvFacts } from "./persistence";

export type CvActionState = { status: "idle" | "error" | "saved"; message: string };
const cvProfilePath = "/account/application-preview/profile/cv";

function refreshCvViews() {
  revalidatePath(cvProfilePath);
  revalidatePath("/account/assistant");
  revalidatePath("/account/settings/profile");
  revalidatePath("/account/application-preview/lever/[board]/[jobId]", "page");
  revalidatePath("/account/application-preview/greenhouse/[jobId]", "page");
}

export async function approveCvFacts(embedded: boolean, _previous: CvActionState, formData: FormData): Promise<CvActionState> {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  if (formData.get("approval") !== "reuse-reviewed-work-facts") {
    return { status: "error", message: "Check the approval box to save these reviewed work facts." };
  }

  if (["role", "skills", "project", "approval"].some((key) => formData.getAll(key).length !== 1)) {
    return { status: "error", message: "Check the reviewed fields and try again." };
  }
  const approved = approvedCvFactsSchema.safeParse({
    v: 1,
    approvedAt: new Date().toISOString(),
    facts: { role: formData.get("role"), skills: formData.get("skills"), project: formData.get("project") },
  });
  if (!approved.success) {
    return { status: "error", message: "Add at least one short work fact. Leave out links, contact details, identity numbers, and sensitive information." };
  }

  try {
    await writeApprovedCvFacts(session.user.id, approved.data);
  } catch {
    return { status: "error", message: "Could not save the reviewed work facts. Try again." };
  }

  refreshCvViews();
  if (embedded !== true) redirect(cvProfilePath);
  return { status: "saved", message: "Reviewed work facts saved." };
}

export async function withdrawCvFacts(embedded: boolean): Promise<void> {
  const session = await getServerSession();
  if (!session) redirect("/sign-in");
  await removeApprovedCvFacts(session.user.id);
  refreshCvViews();
  if (embedded !== true) redirect(cvProfilePath);
}
