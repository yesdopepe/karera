export type ApprovalDecision = "approve" | "edit" | "reject";

export interface EvidenceRef {
  url: string;
  title: string;
  fetchedAt: string;
  contentHash: string;
}

export interface OutreachDraft {
  subject: string;
  body: string;
  evidence: EvidenceRef[];
  recipient: string;
}
