"use server";

import { revalidatePath } from "next/cache";

import { getServerSession } from "@/server/auth/session";
import { db } from "@/server/db/client";

import { hasSearchPreferencesRemovalConfirmation, parseSearchPreferencesForm } from "./preferences";
import { deleteSearchPreferences, writeSearchPreferences } from "./persistence";

export type SearchPreferencesActionState = { status: "idle" | "success" | "error"; message: string };

export async function saveSearchPreferences(
  _previous: SearchPreferencesActionState, formData: FormData,
): Promise<SearchPreferencesActionState> {
  const session = await getServerSession();
  if (!session) return { status: "error", message: "Sign in to save search preferences." };

  const preferences = parseSearchPreferencesForm(formData);
  if (!preferences) return { status: "error", message: "Enter a role and location of up to 80 characters, or leave them blank. Choose a work mode." };

  try {
    await writeSearchPreferences(db, session.user.id, preferences);
  } catch {
    return { status: "error", message: "Could not save your search preferences. Try again." };
  }
  revalidatePath("/account/onboarding");
  revalidatePath("/account/assistant");
  return { status: "success", message: "Search preferences saved." };
}

export async function removeSearchPreferences(
  _previous: SearchPreferencesActionState, formData: FormData,
): Promise<SearchPreferencesActionState> {
  const session = await getServerSession();
  if (!session) return { status: "error", message: "Sign in to remove search preferences." };

  if (!hasSearchPreferencesRemovalConfirmation(formData)) {
    return { status: "error", message: "Confirm that you want to remove your search preferences." };
  }
  try {
    await deleteSearchPreferences(db, session.user.id);
  } catch {
    return { status: "error", message: "Could not remove your search preferences. Try again." };
  }
  revalidatePath("/account/onboarding");
  revalidatePath("/account/assistant");
  return { status: "success", message: "Search preferences removed." };
}
