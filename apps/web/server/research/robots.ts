import { SafeFetchError, type SafeFetch } from "../security/safe-fetch";

type Rule = { allow: boolean; path: string };
export type RobotsRules = { rules: Rule[]; delayMs: number };

const agent = "karerabot";
const allowAll: RobotsRules = { rules: [], delayMs: 0 };

/** RFC 9309: the group naming this agent wins, otherwise the "*" group. */
export function parseRobots(text: string): RobotsRules {
  type Group = { agents: string[]; rules: Rule[]; delayMs: number };
  const groups: Group[] = [];
  let group: Group | null = null;
  let readingAgents = false;
  for (const raw of text.slice(0, 500_000).split(/\r\n|\r|\n/)) {
    const match = /^\s*([a-z-]+)\s*:\s*(.*)$/i.exec(raw.replace(/#.*$/, ""));
    if (!match) continue;
    const key = match[1]!.toLowerCase();
    const value = match[2]!.trim();
    if (key === "user-agent") {
      if (!group || !readingAgents) groups.push(group = { agents: [], rules: [], delayMs: 0 });
      group.agents.push(value.toLowerCase());
      readingAgents = true;
      continue;
    }
    if (key !== "allow" && key !== "disallow" && key !== "crawl-delay") continue;
    readingAgents = false;
    if (!group) continue;
    if (key === "crawl-delay") {
      const seconds = Number(value);
      if (Number.isFinite(seconds) && seconds > 0) group.delayMs = Math.min(seconds * 1000, 60_000);
    } else if (value) group.rules.push({ allow: key === "allow", path: value });
  }
  const named = groups.filter(({ agents }) => agents.includes(agent));
  const chosen = named.length ? named : groups.filter(({ agents }) => agents.includes("*"));
  return { rules: chosen.flatMap(({ rules }) => rules), delayMs: Math.max(0, ...chosen.map(({ delayMs }) => delayMs)) };
}

function matches(pattern: string, path: string) {
  const anchored = pattern.endsWith("$");
  const parts = (anchored ? pattern.slice(0, -1) : pattern).split("*");
  if (!path.startsWith(parts[0]!)) return false;
  let position = parts[0]!.length;
  // Greedy left-to-right search keeps this linear on hostile patterns.
  for (let index = 1; index < parts.length; index += 1) {
    const part = parts[index]!;
    if (anchored && index === parts.length - 1) return path.length - part.length >= position && path.endsWith(part);
    const found = path.indexOf(part, position);
    if (found < 0) return false;
    position = found + part.length;
  }
  return !anchored || position === path.length;
}

export function robotsAllow({ rules }: RobotsRules, url: string): boolean {
  const { pathname, search } = new URL(url);
  const path = pathname + search;
  let best: Rule | null = null;
  for (const rule of rules) {
    if (!matches(rule.path, path)) continue;
    // The longest match decides; an equal match allows.
    if (!best || rule.path.length > best.path.length || (rule.path.length === best.path.length && rule.allow)) best = rule;
  }
  return best?.allow ?? true;
}

/**
 * null means the site could not say what is allowed, so nothing is read. A host
 * that did not answer, or that leads elsewhere, throws like any other read.
 */
export async function readRobots(origin: string, fetcher: SafeFetch, allowHost: (host: string) => boolean): Promise<RobotsRules | null> {
  try {
    const file = await fetcher(origin + "/robots.txt", {
      allowHost, maxBytes: 600_000, timeoutMs: 8_000, contentTypes: /^(?:text\/|$)/,
    });
    return /^\s*</.test(file.text) ? allowAll : parseRobots(file.text);
  } catch (error) {
    if (!(error instanceof SafeFetchError)) throw error;
    // A missing file means no rules. A server error means "do not crawl".
    if (error.code === "http_error" && error.status && error.status < 500) return allowAll;
    // Some hosts answer with their home page or an odd type instead of 404.
    if (error.code === "unsupported_type") return allowAll;
    if (error.code === "http_error" || error.code === "too_large") return null;
    throw error;
  }
}
