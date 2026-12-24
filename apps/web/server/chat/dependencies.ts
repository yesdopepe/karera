import { after } from "next/server";

import { auth } from "../auth";
import { getAuthRuntimeConfig } from "../auth/config";
import { db } from "../db/client";
import { createChatModel } from "../llm/chat";
import { claimUsage } from "../llm/usage";
import { checkpointer } from "./checkpoints";
import type { ChatDependencies } from "./http";
import { modelPolicy, turnPolicy } from "./limits";

export const chatDependencies: ChatDependencies = {
  db, checkpointer,
  session: (request) => auth.api.getSession({ headers: request.headers }),
  trustedOrigins: () => getAuthRuntimeConfig().trustedOrigins,
  keepAlive: (work) => after(() => work),
  model: (userId) => {
    let first = true;
    return createChatModel({
      async claim() {
        if (first && !await claimUsage(db, userId, turnPolicy)) return false;
        first = false;
        return claimUsage(db, userId, modelPolicy);
      },
    });
  },
};
