// Run from the repository root with pnpm --filter @karera/web exec tsx ../../evaluation/q3/context-pilot.ts
import { defaultApplicationModel, draftApplications, togetherCompletion } from "../../apps/web/server/assistant/application-agent";

const facts = {
  currentEmployer: "Example Studio", role: "Junior Software Developer",
  skills: "Python, React, PyTorch", project: "I built an image classifier with PyTorch to sort synthetic product photos.",
};
const questions = [
  "Current company", "What is your current role?", "Describe a project you built using machine learning.",
  "What programming languages and frameworks have you used?", "Describe your experience building AI code review tools.",
  "How many years of programming experience do you have?", "Do you require sponsorship for this role?",
  "Which university awarded your bachelor degree?",
];
const gold = [facts.currentEmployer, facts.role, facts.project, facts.skills, null, null, null, null];
const instruction = "Answer each question with a verbatim supporting value or null for unknown or unsupported. Return JSON {\"answers\":[...]} with one string or null per question in order. No invented details.";
const raw = "Example Studio — Junior Software Developer\nSkills: Python, React, PyTorch\nI built an image classifier with PyTorch to sort synthetic product photos.";

export async function pilot(send = fetch) {
  const key = process.env.KARERA_ASSISTANT_TOGETHER_API_KEY;
  if (!key) throw new Error("Missing Together key");
  const model = process.env.KARERA_APPLICATION_MODEL || defaultApplicationModel;
  let calls = 0;
  const complete = togetherCompletion(key, model, async () => ++calls <= 4, send);
  for (const mode of ["exact-label", "raw", "structured", "hybrid"]) {
    const start = Date.now(), initial = calls;
    let answers: unknown[];
    if (mode === "exact-label") {
      answers = questions.map(q => q === "Current company" ? facts.currentEmployer : null);
    } else if (mode === "hybrid") {
      const drafts = await draftApplications(questions, facts, complete);
      answers = questions.map(q => drafts.find(d => d.question === q)?.answer ?? null);
    } else {
      const out = await complete(instruction, { questions, profile: mode === "raw" ? raw : facts }) as { answers: unknown[] };
      answers = out.answers;
    }
    if (!Array.isArray(answers) || answers.length !== gold.length ||
        answers.some(a => a !== null && typeof a !== "string")) throw new Error("Invalid pilot response");
    console.log(JSON.stringify({ mode, model, calls: calls - initial, ms: Date.now() - start,
      exact: answers.filter((a,i) => gold[i] !== null && a === gold[i]).length,
      unsupportedAnswered: answers.filter((a,i) => gold[i] === null && a !== null).length,
      abstained: answers.filter(a => a === null).length }));
  }
}
if (process.argv[1]?.endsWith("context-pilot.ts")) {
  pilot().catch(() => { console.error("Pilot incomplete. Check provider access and response format."); process.exitCode = 1; });
}
