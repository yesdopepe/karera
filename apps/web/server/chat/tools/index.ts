import { prepareApplication, readApplication, requestSubmission } from "./applications";
import { buildCampaign, editCampaignEmail, pauseCampaign, readCampaign, requestSending, updateCampaign } from "./campaigns";
import { markJob, readJob, searchJobs, showJobs } from "./jobs";
import { addContact, checkContact, draftEmail, editDraft, findContacts, readResearch, researchCompany } from "./outreach";
import { answerPreference, askPreference, readProfile, savePreference } from "./profile";
import { showActivity, showStatus } from "./status";
import type { Tool } from "./tool";

/** Everything the model may ask for. There is no tool that approves, submits, sends or continues sending. */
export const tools: readonly Tool[] = [
  searchJobs, readJob, showJobs, markJob, askPreference, answerPreference, savePreference, readProfile,
  prepareApplication, readApplication, requestSubmission,
  researchCompany, readResearch, findContacts, checkContact, addContact, draftEmail, editDraft,
  buildCampaign, readCampaign, updateCampaign, editCampaignEmail, requestSending, pauseCampaign,
  showStatus, showActivity,
];
export const toolNamed = (name: string) => tools.find((tool) => tool.name === name);
