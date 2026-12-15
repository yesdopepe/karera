import { ASSISTANT_MODE, type AssistantReply } from "./contract";

const stop = /^(?:please\s+)?(?:stop|cancel|pause)(?:\s+(?:the |this )?(?:search|application|task))?[.!]?$/i;
const doNotSearch = /\b(?:don['’]t|do not|no need to|never)\s+(?:search|look|find)\b/i;
const acknowledgement = /^(?:ok(?:ay)?|thanks?(?: you)?|got it|cool|great)[.!]?$/i;
const outbound = /^(?:please )?(?:i (?:want|need) you to )?(?:send|submit|schedule|apply)\b/i;
export const workflowHelpSuggestion = "Show me the workflow";
const workflowHelp = /^(?:please )?(?:show me (?:the |karera['’]s )?workflow|explain (?:the |karera['’]s )?workflow|walk me through (?:the |karera['’]s )?workflow|how (?:do i (?:use karera|get started(?: with karera)?)|does (?:karera|this|the workflow|(?:the )?job search) work)|what can (?:karera|you) do(?: here)?|karera help)(?:,? please)?[.!?]*$/iu;

export function controlTurn(text: string): "stop" | "acknowledgement" | "outbound" | "workflow-help" | null {
  if (stop.test(text) || doNotSearch.test(text)) return "stop";
  if (acknowledgement.test(text)) return "acknowledgement";
  if (outbound.test(text)) return "outbound";
  if (workflowHelp.test(text.trim().replace(/\s+/gu, " "))) return "workflow-help";
  return null;
}

export function workflowHelpReply(): AssistantReply {
  return {
    mode: ASSISTANT_MODE,
    text: [
      "1. Tell me the role and location you want. Pick an exact posting from the results.",
      "2. Open Application Review. Check the answers from your approved profile and confirm supported questions there. Check the employer’s form for anything still missing.",
      "3. If outreach would help, open Outreach to prepare a draft backed by sources you can check.",
      "Karera doesn’t send email or submit applications from this workspace.",
    ].join("\n"),
    suggestions: ["Find job leads", "Prepare an application", "Draft outreach"],
  };
}
