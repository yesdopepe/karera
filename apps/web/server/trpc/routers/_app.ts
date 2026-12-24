import { createCallerFactory, router } from "../init";
import { accountRouter } from "./account";
import { applicationRouter } from "./application";
import { approvalRouter } from "./approval";
import { campaignRouter } from "./campaign";
import { chatRouter } from "./chat";
import { mailRouter } from "./mail";
import { jobsRouter } from "./jobs";
import { outreachRouter } from "./outreach";
import { preferencesRouter } from "./preferences";
import { profileRouter } from "./profile";
import { systemRouter } from "./system";
import { workflowRouter } from "./workflow";

export const appRouter = router({
  account: accountRouter,
  application: applicationRouter,
  approval: approvalRouter,
  campaign: campaignRouter,
  chat: chatRouter,
  mail: mailRouter,
  jobs: jobsRouter,
  outreach: outreachRouter,
  preferences: preferencesRouter,
  profile: profileRouter,
  system: systemRouter,
  workflow: workflowRouter,
});

export type AppRouter = typeof appRouter;

export const createCaller = createCallerFactory(appRouter);
