import { createCallerFactory, router } from "../init";
import { accountRouter } from "./account";
import { applicationRouter } from "./application";
import { approvalRouter } from "./approval";
import { outreachRouter } from "./outreach";
import { profileRouter } from "./profile";
import { systemRouter } from "./system";
import { workflowRouter } from "./workflow";

export const appRouter = router({
  account: accountRouter,
  application: applicationRouter,
  approval: approvalRouter,
  outreach: outreachRouter,
  profile: profileRouter,
  system: systemRouter,
  workflow: workflowRouter,
});

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
