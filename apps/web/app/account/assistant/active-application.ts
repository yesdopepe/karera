import { isLeverBoard, isLeverPostingId } from "../../../server/leads/lever-boards";
import { isGreenhouseWorkspaceJob, type WorkspaceParams } from "./workspace-href";

export function selectedApplication(params: WorkspaceParams) {
  if (params.review !== "application" || typeof params.job !== "string") return null;
  if (params.board === undefined && isGreenhouseWorkspaceJob(params.job)) {
    return { provider: "Greenhouse", key: `greenhouse/${params.job}`, jobId: params.job } as const;
  }
  if (typeof params.board === "string" && isLeverBoard(params.board) && isLeverPostingId(params.job)) {
    return { provider: "Lever", key: `lever/${params.board}/${params.job}`, board: params.board, jobId: params.job } as const;
  }
  return null;
}

export type ApplicationProgress = {
  ready: number;
  required: number;
  confirmed: number;
  outstanding: number;
  unverified: number;
  partial?: boolean;
};

export type OpenApplication = {
  scope: string;
  title: string;
  progress: ApplicationProgress | null;
};
