"use server";

import { getServerSession } from "@/server/auth/session";
import { requestRound, type RoundInput } from "./preference-round";

export async function refinePreferences(input: RoundInput) {
  try {
    const base = process.env.PREFERENCE_SERVICE_URL;
    if (!base || !(await getServerSession())) return null;
    return await requestRound(base, input);
  } catch {
    return null;
  }
}
