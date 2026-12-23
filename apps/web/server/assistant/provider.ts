import {
  ASSISTANT_MODE,
  type AssistantHandoff,
  type AssistantReply,
} from "./contract";
import { roleAlternatives } from "./openai-intent";
import { controlTurn, workflowHelpReply, workflowHelpSuggestion } from "./control-turn";

type Topic = "leads" | "application" | "outreach" | "campaign" | "profile";
type WorkMode = "remote" | "hybrid" | "on-site";
type WorkModePreference = { mode: WorkMode | null; excluded: WorkMode[]; clarify: boolean };
type SearchState = { role: string; location: string | null; workModeQuestion: WorkModePreference | null; clarifyPlace: boolean };
export type AssistantReadTools = {
  hasSavedProfile: () => Promise<boolean>;
};

// The browser speaks only the reply contract. The agent policy decides which
// capabilities run; interpretation does not grant access to additional tools.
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

// The search tool has one positive location, not an exclusion list. A model
// hint is grounded by word presence, so it cannot resolve "not in Ankara".
// Keep these turns local and require a positive choice, including on replay.
function needsPositiveLocation(text: string, workMode: WorkModePreference, place: string | null): boolean {
  if (place && (/\b(?:or|and)\b/i.test(place) || (workMode.mode && place.toLowerCase() !== workMode.mode))) return true;
  // Match a locative or a place supported by the interpreter, not arbitrary
  // negatives such as "no experience required" or a "no-code developer".
  const folded = text.normalize("NFKD").replace(/\p{M}/gu, "").replace(/ı/g, "i");
  return /\b(?:not|no|never|except|excluding|exclude|avoid|rather than|instead of|anywhere but)\s+(?:in|near|around|istanbul|ankara|izmir|elazig|turkey|turkiye)\b/iu.test(folded)
    || /\b(?:in|near|around)\s+[^,;]+[,;]?\s+(?:not|except|excluding|rather than|instead of)\s+/iu.test(text);
}

export function canInterpretLeadMessage(text: string): boolean {
  const topic = detectTopic(text);
  const workMode = workModePreference(text);
  return (topic === null || topic === "leads") && !workMode.clarify &&
    workMode.excluded.length === 0 && !needsPositiveLocation(text, workMode, locationIn(text));
}

function cleanFilter(value: string | undefined): string {
  return (value ?? "").trim().replace(/[.!?,;:]+$/u, "").trim().slice(0, 80);
}

function withoutTrailingPlease(text: string): string {
  return text.replace(/,?\s+please[.!?]*$/iu, "").trim();
}

function locationIn(text: string): string | null {
  text = withoutTrailingPlease(text);
  if (/\b(?:anywhere|any location|no preference|doesn.t matter)\b/i.test(text)) return "";
  const explicit = text.match(/(?:^|[,;]\s*)location:\s*([^,;]+)$/i)?.[1];
  const named = text.match(/(?:^|\s)(?:in(?!\s+person\b)|near|around)\s+([\p{L}][\p{L} .'-]{1,48})[.!?]?$/iu)?.[1];
  if (explicit || named) return cleanFilter(explicit ?? named);
  return null;
}

function roleIn(text: string): string {
  const labelled = text.match(/(?:^|[,;]\s*)role:\s*([^,;]+)/i)?.[1];
  if (labelled) return cleanFilter(labelled);
  // Remove request framing before capturing the free-form title. Keep
  // "help desk", seniority and other details the model's coarse role lacks.
  const request = text.trim().replace(/\s+/gu, " ")
    .replace(/^(?:(?:can|could|would) you |please |how about )+/i, "")
    .replace(/^i(?:['’]m| am) (?:looking|searching) for |^i (?:want|need|would like)(?: to)? /i, "")
    .replace(/^(?:(?:help|mind helping) me (?:to )?)?(?:find|show|get|see|search(?: for)?|look for)(?: me)? /i, "");
  const phrase = request.match(/(?:^|\bfor\s+)([\p{L}\p{N}+#. &/-]{1,70}?)\s+(?:jobs?|openings?|roles?|internships?)(?:\s|[.!?,]|$)/iu)?.[1];
  const clean = cleanFilter(phrase
    ?.replace(/\b(?:(?:not|no|non|only|rather than|instead of)[ -])?(?:remote|hybrid|on[- ]?site|in[ -]person)(?:[- ]only)?\b/gi, "")
    .trim().replace(/\s+/g, " ").replace(/^(?:an?|some) /i, ""));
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
  text = cleanFilter(withoutTrailingPlease(text));
  if (!/^[\p{L}][\p{L} .'-]{1,40}$/u.test(text)) return null;
  if (/^(?:both|either|neither)(?:\s+(?:one|of them))?$/iu.test(text)) return null;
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
  if (controlTurn(turns.at(-1) ?? "") === "workflow-help") return workflowHelpReply();
  let topic: Topic | null = null;
  let requestedLocation = false;
  let pendingRoles: [string, string] | null = null;
  const search: SearchState = { role: "", location: null, workModeQuestion: null, clarifyPlace: false };

  for (const [index, text] of turns.entries()) {
    // The agent answered these turns without interpreting them. On replay,
    // keep their original indices for lead hints but don't make them filters.
    if (controlTurn(text)) continue;
    const explicit = detectTopic(text);
    const hint = canInterpretLeadMessage(text) ? leadHints.get(index) : undefined;
    const wasWaitingForRole = topic === "leads" && !search.role;
    const wasWaitingForLocation = topic === "leads" && Boolean(search.role) && search.location === null;
    const alternatives = roleAlternatives(text);
    const explicitRole = roleIn(text) || hint?.role || "";
    if (explicit) topic = explicit;
    else if (hint || (!topic && (explicitRole || alternatives))) topic = "leads";
    if (topic !== "leads") pendingRoles = null;

    if (topic === "leads") {
      const workMode = workModePreference(text);
      const place = locationIn(text);
      const explicitLocation = workMode.excluded.length > 0 ? workMode.mode : place ?? workMode.mode ?? hint?.location ?? null;
      if (alternatives) {
        // Both labels come from the user's words, so model failure cannot
        // hide them, choose a winner, or trigger a search.
        pendingRoles = alternatives;
        search.role = "";
      } else if (pendingRoles) {
        const ordinal = /^(?:the )?(first|second)(?: one)?(?:,? please)?[.!]?$/iu.exec(text)?.[1]?.toLowerCase();
        const choice = pendingRoles.find((label) => label === cleanFilter(text).toLowerCase());
        const selected = ordinal
          ? pendingRoles[ordinal === "first" ? 0 : 1] : choice || explicitRole;
        if (selected && !/\b(?:not|no|neither|except|never|exclude|avoid|don['’]t)\b/iu.test(text)) {
          search.role = selected;
          pendingRoles = null;
        }
      } else if (explicitRole) search.role = explicitRole;
      else if (wasWaitingForRole && !explicit && explicitLocation === null && !workMode.clarify) search.role = roleReply(text);
      if (workMode.clarify) {
        search.location = null;
        search.workModeQuestion = workMode;
      } else if (needsPositiveLocation(text, workMode, place)) {
        search.location = null;
        search.clarifyPlace = true;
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
      if (pendingRoles) {
        const [first, second] = pendingRoles;
        const keep = search.location ? " I’ll keep the location filter: " + search.location + "." : "";
        return reply("Which should I check first: " + first + " or " + second + "?" + keep,
          pendingRoles.map((role) => role[0].toUpperCase() + role.slice(1)));
      }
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
        if (search.clarifyPlace) {
          return reply("I can filter by one city or work mode at a time. Which one should I use?", ["Any location"]);
        }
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
        "A campaign sends your outreach drafts from your own Gmail, with follow-ups that stop when someone replies. Write a draft in Outreach first, then open Campaigns to read every email and approve them. Nothing is sent before you approve.",
        ["Draft outreach", "Find job leads"], { label: "Open campaigns", href: "/account/campaigns" },
      );
    case "outreach":
      return reply(
        "Open Outreach and enter a company website or choose a job. Karera reads the company's own pages, shows its sources and helps you write a short email. This conversation does not send email.",
        ["Find job leads", "Check my profile"], { label: "Open Outreach", href: "/account/outreach" },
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
        [...suggestedStarts, workflowHelpSuggestion],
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
