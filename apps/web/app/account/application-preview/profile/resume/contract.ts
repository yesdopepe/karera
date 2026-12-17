export const maxSavedResumeBytes = 3 * 1024 * 1024;
export const pdfMime = "application/pdf";
export const docxMime = "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
export const resumeRoute = "/account/application-preview/profile/resume/file";
export const resumeConsent = "private-file-storage-v1";
export type ResumeMime = typeof pdfMime | typeof docxMime;

export type SavedResumeMetadata = {
  id: string;
  filename: string;
  mimeType: ResumeMime;
  size: number;
  updatedAt: Date;
};
