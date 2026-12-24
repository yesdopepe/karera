import { deliveryPolicy } from "../../campaigns/eligibility";
import { createGmailProvider } from "../../mail/connection";
import { protectedProcedure, router } from "../init";

export const mailRouter = router({
  status: protectedProcedure.query(async ({ ctx }) => ({
    ...await createGmailProvider(ctx.db).status(ctx.session.user.id),
    delivery: deliveryPolicy().mode,
  })),

  disconnect: protectedProcedure.mutation(({ ctx }) => createGmailProvider(ctx.db).disconnect(ctx.session.user.id, ctx.requestId)),
});
