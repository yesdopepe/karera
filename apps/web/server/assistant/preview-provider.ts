import {
  getOpenAIIntentInterpreter,
  validateLeadInterpretation,
  type OpenAIIntentInterpreter,
  type OpenAILeadIntent,
} from "./openai-intent";
import {
  canInterpretLeadMessage,
  deterministicAssistantProvider,
  replyFromLocalRules,
  type AssistantProvider,
  type LeadFilterHint,
} from "./provider";

const roles: Record<OpenAILeadIntent["role"], string | undefined> = {
  unspecified: undefined, any: "any role", data_engineer: "data engineer", data_analyst: "data analyst",
  machine_learning: "machine learning", software_engineer: "software engineer", frontend: "front end",
  backend: "back end", mobile_developer: "mobile developer", product_design: "product design",
  devops: "devops", qa: "qa",
};
const locations: Record<OpenAILeadIntent["location"], string | undefined> = {
  unspecified: undefined, any: "", remote: "remote", hybrid: "hybrid", on_site: "on-site", istanbul: "Istanbul",
  ankara: "Ankara", izmir: "Izmir", elazig: "Elazığ", turkiye: "Türkiye",
};

function toLocalFilters(intent: OpenAILeadIntent): LeadFilterHint {
  return { role: roles[intent.role], location: locations[intent.location] };
}

export function createPreviewAssistantProvider(
  getInterpreter: () => OpenAIIntentInterpreter | null = () => getOpenAIIntentInterpreter(),
): AssistantProvider {
  return {
    async reply(turns, tools, options) {
      const interpreter = getInterpreter();
      if (!interpreter) return deterministicAssistantProvider.reply(turns, tools);

      const latestIndex = turns.length - 1;
      const latest = turns[latestIndex];
      const leadHints = new Map<number, LeadFilterHint>();
      // Hints live only in tab state. Never trust their role, location, index or
      // topic on replay, and never send these past turns to the interpreter.
      for (const entry of options?.priorLeadInterpretations ?? []) {
        if (!Number.isInteger(entry.turn) || entry.turn < 0 || entry.turn >= latestIndex || leadHints.has(entry.turn)) continue;
        const text = turns[entry.turn];
        if (!canInterpretLeadMessage(text)) continue;
        const hint = validateLeadInterpretation(text, entry.intent);
        if (hint) leadHints.set(entry.turn, toLocalFilters(hint));
      }

      let latestHint: OpenAILeadIntent | null = null;
      if (latest && options?.allowExternalInterpretation === true && canInterpretLeadMessage(latest)) {
        try {
          const result = await interpreter({ message: latest, allowExternalInterpretation: true });
          if (result.status === "interpreted") latestHint = validateLeadInterpretation(latest, result.intent);
        } catch {
          // The original local flow is still available if the optional provider fails.
        }
      }
      if (latestHint) leadHints.set(latestIndex, toLocalFilters(latestHint));

      const reply = await replyFromLocalRules(turns, tools, leadHints);
      return latestHint ? { ...reply, leadInterpretation: latestHint } : reply;
    },
  };
}

export function isExternalLeadInterpretationAvailable(): boolean {
  return getOpenAIIntentInterpreter() !== null;
}
