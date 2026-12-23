import { createCallerFactory, router } from "../init";
import { accountRouter } from "./account";
import { approvalRouter } from "./approval";
import { jobsRouter } from "./jobs";
import { outreachRouter } from "./outreach";
import { preferencesRouter } from "./preferences";
import { profileRouter } from "./profile";
import { systemRouter } from "./system";
import { workflowRouter } from "./workflow";

export const appRouter = router({
  account: accountRouter,
  approval: approvalRouter,
  jobs: jobsRouter,
  outreach: outreachRouter,
  preferences: preferencesRouter,
  profile: profileRouter,
  system: systemRouter,
  workflow: workflowRouter,
});

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
