import type { Page } from "playwright";

import type { AnswerValue, FormField } from "../form";
import type { Posting } from "../posting";
import type { NetworkPolicy } from "./session";

export type OpenResult =
  | { state: "form"; captcha: boolean }
  | { state: "closed" | "login" | "unrecognised" };

export type ResumeFile = { name: string; mimeType: string; buffer: Buffer };

/**
 * One provider's form. A new version is a new module, so an application keeps
 * the reading rules it was reviewed with: the version is part of the form hash.
 */
export interface FormAdapter {
  version: string;
  policy: (posting: Posting) => NetworkPolicy;
  open: (page: Page, posting: Posting) => Promise<OpenResult>;
  /** Pass the fields already read to keep their options, because filled menus can hide some. */
  read: (page: Page, known?: readonly FormField[]) => Promise<FormField[]>;
  attachResume: (page: Page, field: FormField, file: ResumeFile) => Promise<boolean>;
  /** Puts one answer in and returns what the form then shows, or null if it did not take it. */
  fill: (page: Page, field: FormField, value: AnswerValue) => Promise<AnswerValue | null>;
  current: (page: Page, field: FormField) => Promise<AnswerValue | null>;
  /** Presses the employer's own submit button once. */
  submit: (page: Page) => Promise<void>;
  confirmation: (page: Page, posting: Posting) => Promise<string | null>;
}

export const cleanLabel = (value: string) =>
  value.replace(/[\s\p{Cc}\p{Cf}]+/gu, " ").replace(/\s*[*✱]\s*$/u, "").trim().slice(0, 1_000);
