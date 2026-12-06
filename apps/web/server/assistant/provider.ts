import {
  ASSISTANT_MODE,
  type AssistantHandoff,
  type AssistantReply,
} from "./contract";

type Topic = "leads" | "application" | "outreach" | "campaign" | "profile";
type WorkMode = "remote" | "hybrid" | "on-site";
type WorkModePreference = { mode: WorkMode | null; excluded: WorkMode[]; clarify: boolean };
type SearchState = { role: string; location: string | null; workModeQuestion: WorkModePreference | null };
export type AssistantReadTools = {
  hasSavedProfile: () => Promise<boolean>;
};

// The browser speaks only the reply contract. A future planner may replace this
// adapter without adding permissions to the chat transport or accepting model URLs.
export type AssistantReplyOptions = {
  allowExternalInterpretation?: boolean;
  priorLeadInterpretations?: ReadonlyArray<{ turn: number; intent: unknown }>;
};

export type AssistantProvider = {
  reply: (turns: readonly string[], tools: AssistantReadTools, options?: AssistantReplyOptions) => Promise<AssistantReply>;
};

export type LeadFilterHint = { role?: string; location?: string };

const suggestedStarts = ["Find job leads", "Prepare an application", "Draft outreach"];

function detectTopic(text: string): Topic | null {
  if (/\b(?:profile|cv status)\b/i.test(text)) return "profile";
  if (/\b(?:campaigns?|follow[ -]ups?)\b/i.test(text)) return "campaign";
  if (/\b(?:outreach|cold e-?mail|draft (?:an? )?e-?mail|e-?mail (?:a |the )?(?:company|recruiter))\b/i.test(text)) return "outreach";
  if (/\b(?:apply|applying|application|greenhouse questions)\b/i.test(text)) return "application";
  if (/\b(?:jobs?|leads?|openings?|search|internships?|roles?)\b/i.test(text)) return "leads";
  return null;
}

const workModes: WorkMode[] = ["remote", "hybrid", "on-site"];

function workModePreference(text: string): WorkModePreference {
  const positive = new Set<WorkMode>();
  const excluded = new Set<WorkMode>();
  for (const match of text.matchAll(/\b(remote|hybrid|on[- ]?site|in[ -]person)\b/giu)) {
    const raw = match[0].toLowerCase();
    const mode = raw === "remote" || raw === "hybrid" ? raw : "on-site";
    const prefix = text.slice(0, match.index).trimEnd();
    const suffix = text.slice(match.index + match[0].length);
    const negative = /(?:\b(?:not|no|never|non|exclude|avoid|without)|\b(?:anything but|rather than|instead of|prefer .{1,32} over|less interested in))[- ]*$/iu.test(prefix)
      || /\b(?:don['’]t|do not|wouldn['’]t|won['’]t|cannot|can['’]t)\s+(?:(?:want|prefer|consider|do|work|accept|be|look for)\s+)?$/iu.test(prefix + " ")
      || /^\s+(?:won['’]t work|doesn['’]t work|is out|is not an option|isn['’]t an option)\b/iu.test(suffix);
    (negative ? excluded : positive).add(mode);
  }
  for (const mode of excluded) positive.delete(mode);
  const [mode] = positive;
  return { mode: positive.size === 1 ? mode : null, excluded: [...excluded],
    clarify: positive.size > 1 || (positive.size === 0 && excluded.size > 0) };
}

export function canInterpretLeadMessage(text: string): boolean {
  const topic = detectTopic(text);
  const workMode = workModePreference(text);
  return (topic === null || topic === "leads") && !workMode.clarify && workMode.excluded.length === 0;
}

function cleanFilter(value: string | undefined): string {
  return (value ?? "").trim().replace(/[.!?,;:]+$/u, "").trim().slice(0, 80);
}

function locationIn(text: string): string | null {
  if (/\b(?:anywhere|any location|no preference|doesn.t matter)\b/i.test(text)) return "";
  const explicit = text.match(/(?:^|[,;]\s*)location:\s*([^,;]+)$/i)?.[1];
  const named = text.match(/(?:^|\s)(?:in|near|around)\s+([\p{L}][\p{L} .'-]{1,48})[.!?]?$/iu)?.[1];
  if (explicit || named) return cleanFilter(explicit ?? named);
  return null;
}

function roleIn(text: string): string {
  const labelled = text.match(/(?:^|[,;]\s*)role:\s*([^,;]+)/i)?.[1];
  if (labelled) return cleanFilter(labelled);
  const phrase = text.match(/(?:^|\bfor\s+)(?:an?\s+)?([\p{L}\p{N}+#. &/-]{2,70}?)\s+(?:jobs?|openings?|roles?|internships?)(?:\s|[.!?,]|$)/iu)?.[1];
  const clean = cleanFilter(
    phrase?.replace(/^(?:(?:can|could) you\s+|please\s+|(?:find|show|get|search for|look for)(?: me)?\s+|i(?:'m| am) looking for\s+|i (?:want|need|would like)(?: to (?:find|see))?\s+|an?\s+|remote\s+|hybrid\s+)+/i, ""),
  );
  if (clean && !/^(?:find|look for|search for|show me|new|some|any|a|an|job|find job|target|the best|open)$/i.test(clean)) return clean;
  if (/\b(?:any role|any kind of job|anything is fine)\b/i.test(text)) return "any role";
  const known = text.match(/\b(?:data engineer(?:ing)?|data analyst|machine learning|software engineer(?:ing)?|(?:front|back)[- ]?end(?: engineer)?|product design(?:er)?|devops|qa engineer|mobile developer)\b/i)?.[0];
  return cleanFilter(known);
}

function roleReply(text: string): string {
  const wordCount = text.trim().split(/\s+/).length;
  if (wordCount > 6 || !/^[\p{L}\p{N}][\p{L}\p{N} .+#-]{1,55}$/u.test(text)) return "";
  if (/\b(?:hello|hey|help|how|where|what|find|search|okay|please|thanks|job leads)\b/i.test(text)) return "";
  return cleanFilter(text);
}

function locationReply(text: string): string | null {
  if (!/^[\p{L}][\p{L} .'-]{1,40}$/u.test(text)) return null;
  if (/\b(?:hello|hey|help|how|where|what|find|search|okay|please|thanks|job leads)\b/i.test(text)) return null;
  return cleanFilter(text);
}

function searchHandoff(state: SearchState): AssistantHandoff {
  const query = new URLSearchParams({ search: "1" });
  if (state.role !== "any role") query.set("keyword", state.role);
  if (state.location) query.set("location", state.location);
  return { label: "Review matching job leads", href: `/account/leads?${query.toString()}` };
}

function reply(text: string, suggestions: string[] = [], handoff?: AssistantHandoff): AssistantReply {
  return { mode: ASSISTANT_MODE, text, suggestions, ...(handoff ? { handoff } : {}) };
}

export async function replyFromLocalRules(
  turns: readonly string[],
  tools: AssistantReadTools,
  leadHints: ReadonlyMap<number, LeadFilterHint> = new Map(),
): Promise<AssistantReply> {
  let topic: Topic | null = null;
  let requestedLocation = false;
  const search: SearchState = { role: "", location: null, workModeQuestion: null };

  for (const [index, text] of turns.entries()) {
    const explicit = detectTopic(text);
    const hint = canInterpretLeadMessage(text) ? leadHints.get(index) : undefined;
    const wasWaitingForRole = topic === "leads" && !search.role;
    const wasWaitingForLocation = topic === "leads" && Boolean(search.role) && search.location === null;
    const explicitRole = roleIn(text) || hint?.role || "";
    if (explicit) topic = explicit;
    else if (hint || (!topic && explicitRole)) topic = "leads";

    if (topic === "leads") {
      const workMode = workModePreference(text);
      const place = locationIn(text);
      const explicitLocation = workMode.excluded.length > 0 ? workMode.mode : place ?? workMode.mode ?? hint?.location ?? null;
      if (explicitRole) search.role = explicitRole;
      else if (wasWaitingForRole && !explicit && explicitLocation === null && !workMode.clarify) search.role = roleReply(text);
      if (workMode.clarify) {
        search.location = null;
        search.workModeQuestion = workMode;
      } else if (workMode.mode || place === "" || (explicitLocation !== null && !search.workModeQuestion)) {
        search.location = explicitLocation;
        search.workModeQuestion = null;
      } else if (!search.workModeQuestion && wasWaitingForLocation && !explicit && !explicitRole && requestedLocation) {
        search.location = locationReply(text);
      }
      requestedLocation = Boolean(search.role) && search.location === null;
    }
  }

  switch (topic) {
    case "leads": {
      if (!search.role) {
        return reply("What kind of role are you after? You can give me a title, a field, or say you’re open to anything.",
          ["Data engineer", "Software engineering", "Any role"]);
      }
      if (search.workModeQuestion) {
        const choices = workModes.filter((mode) => !search.workModeQuestion?.excluded.includes(mode));
        const remaining = choices.map((mode) => mode === "remote" ? "Remote" : mode === "hybrid" ? "Hybrid" : "On-site");
        return reply("I can search for one work mode at a time. Which mode should I use, or should I leave work mode unfiltered?",
          [...remaining, "Any location"]);
      }
      if (search.location === null) {
        const role = search.role === "any role" ? "a broad search" : search.role;
        return reply("Got it: " + role + ". Do you want remote work, a particular city, or any location?",
          ["Remote", "Istanbul", "Any location"]);
      }
      const role = search.role === "any role" ? "any role" : search.role;
      const area = search.location || "any location";
      return reply(
        "I’ve set up a search for " + role + " with location: " + area
          + ". Open the review to check listings and their employer sources. I haven’t searched or applied from this chat.",
        ["Prepare an application", "Draft outreach"], searchHandoff(search),
      );
    }
    case "application":
      return reply(
        "Open Application Review to use approved profile facts on a supported Greenhouse listing. Karera fills the fields it knows and flags the rest for you to review. Nothing is submitted from this chat.",
        ["Find job leads", "Check my profile"], { label: "Open Application Review", href: "/account/application-preview" },
      );
    case "campaign":
      return reply(
        "Review a simulated campaign with sample recipients and conditional follow-ups. Approval records only a dry-run receipt; nothing is sent or scheduled.",
        ["Find job leads", "Draft outreach"], { label: "Review a campaign dry run", href: "/account/outreach/campaign" },
      );
    case "outreach":
      return reply(
        "Start with the company and a source you trust. Open Outreach to review the evidence and edit the draft yourself. This conversation does not send email.",
        ["Find job leads", "Check my profile"], { label: "Open Outreach Review", href: "/account/outreach" },
      );
    case "profile": {
      const hasProfile = await tools.hasSavedProfile();
      return reply(
        hasProfile
          ? "Your account has a saved career profile. I checked whether it exists; I didn’t load or share its contents."
          : "There isn’t a saved career profile on this account yet. You can still search for jobs or review a draft.",
        suggestedStarts,
        { label: "Review your career profile", href: "/account/application-preview/profile" },
      );
    }
    default:
      return reply(
        "What should we work on: finding roles, preparing an application, or drafting outreach? A sentence about what you’re aiming for is enough to start.",
        suggestedStarts,
      );
  }
}

export const deterministicAssistantProvider: AssistantProvider = {
  reply: (turns, tools) => replyFromLocalRules(turns, tools),
};

export function getAssistantProvider(mode = process.env.KARERA_ASSISTANT_MODE?.trim() || ASSISTANT_MODE): AssistantProvider {
  if (mode !== ASSISTANT_MODE) throw new Error("Unsupported Karera assistant mode");
  return deterministicAssistantProvider;
}
