import { createCallerFactory, router } from "../init";
import { accountRouter } from "./account";
import { approvalRouter } from "./approval";
import { profileRouter } from "./profile";
import { systemRouter } from "./system";
import { workflowRouter } from "./workflow";

export const appRouter = router({
  account: accountRouter,
  approval: approvalRouter,
  profile: profileRouter,
  system: systemRouter,
  workflow: workflowRouter,
});

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
