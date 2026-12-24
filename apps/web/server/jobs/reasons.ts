import type { Evidence } from "../preferences/evidence";
import { dimensions, valueLabel, vocabulary, type Dimension, type JobFeatureValues } from "./vocabulary";

export type Reason = { tone: "for" | "against"; text: string; answerId: string | null };
type Answered = { id: string; evidence: Evidence };

/** Below this a learned weight is too close to neutral to be a reason. */
const noticeable = 0.25;

/** The latest answer that says something about this value, in words. */
function fromAnswers(answers: readonly Answered[], dimension: Dimension, value: string, liked: boolean): { text: string; id: string } | null {
  for (const { id, evidence } of [...answers].reverse()) {
    if (evidence.kind === "text") {
      const said = evidence.statements.find((item) => item.dimension === dimension && item.value === value && item.stance === (liked ? "prefer" : "avoid"));
      if (said) return { id, text: liked ? "you said you want this" : "you said you would rather avoid this" };
    } else if (typeof evidence.answer === "number") {
      const chosen = evidence.options[evidence.answer]?.[dimension];
      const offered = evidence.options.some((option) => option[dimension] === value);
      // A value that every option shares was not part of the choice.
      if (!offered || !chosen || evidence.options.every((option) => option[dimension] === value)) continue;
      if (liked && chosen === value) return { id, text: "you chose this" };
      if (!liked && chosen !== value) return { id, text: `you chose ${valueLabel(dimension, chosen)} instead` };
    }
  }
  return null;
}

/** Explains a job's place with the person's own answers, strongest first. Unknown facts are left out. */
export function jobReasons(facts: JobFeatureValues | null, weights: Record<string, number>, answers: readonly Answered[], profileFit: number | null): Reason[] {
  const reasons: Reason[] = [];
  const known = facts ? dimensions.flatMap((dimension) => facts[dimension] ? [{ dimension, value: facts[dimension], weight: weights[`${dimension}:${facts[dimension]}`] ?? 0 }] : []) : [];
  for (const { dimension, value, weight } of known.filter((item) => Math.abs(item.weight) >= noticeable).sort((a, b) => Math.abs(b.weight) - Math.abs(a.weight))) {
    const source = fromAnswers(answers, dimension, value, weight > 0);
    // Without an answer that names it, the weight is only a side effect of others.
    if (source) reasons.push({ tone: weight > 0 ? "for" : "against", text: `${valueLabel(dimension, value)}: ${source.text}`, answerId: source.id });
  }
  // One standard deviation above the average open job, or about the best sixth.
  if (profileFit !== null && profileFit >= 1) reasons.push({ tone: "for", text: "Close to your approved profile", answerId: null });
  return reasons;
}

export const missingFacts = (facts: JobFeatureValues) => dimensions.filter((dimension) => !facts[dimension]).map((dimension) => vocabulary[dimension].label);
