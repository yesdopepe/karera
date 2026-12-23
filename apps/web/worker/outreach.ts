import { deliveryPolicy } from "../server/campaigns/eligibility";
import { sendCampaignMessage } from "../server/campaigns/send";
import { syncCampaigns } from "../server/campaigns/sync";
import { db } from "../server/db/client";
import { createGmailProvider } from "../server/mail/connection";
import { createLogger } from "../server/observability/logger";
import { enqueue } from "../server/queue/client";

const log = createLogger("karera-worker");
const mail = createGmailProvider(db);

export async function sendOutreach({ messageId }: { messageId: string }) {
  const result = await sendCampaignMessage({ db, mail, policy: deliveryPolicy }, messageId);
  log.info("outreach_send", { messageId, result });
}

export async function syncOutreach(_payload: object, signal: AbortSignal) {
  const report = await syncCampaigns({
    db, mail, enqueueSend: (messageId) => enqueue("outreach.send", { messageId }, { key: messageId }),
  }, signal);
  log.info("outreach_sync", report);
}
