import { isValidContact, type ContactDraft, type ContactKey } from "../greenhouse/answers";

type ContactItem = {
  id: "name" | "email" | "phone";
  label: string;
  value: string | null;
};

function approvedValue(contact: ContactDraft | null, key: ContactKey): string | null {
  const value = contact?.[key].trim() ?? "";
  return value && isValidContact(key, value) ? value : null;
}

/**
 * Generic copy aid, not a model of a Lever employer's form; no requiredness
 * or submission readiness is inferred and no identity fallback is allowed.
 */
export function buildLeverContactChecklist(contact: ContactDraft | null): ContactItem[] {
  const firstName = approvedValue(contact, "firstName");
  const lastName = approvedValue(contact, "lastName");
  return [
    { id: "name", label: "Full name", value: firstName && lastName ? `${firstName} ${lastName}` : null },
    { id: "email", label: "Email", value: approvedValue(contact, "email") },
    { id: "phone", label: "Phone", value: approvedValue(contact, "phone") },
  ];
}
