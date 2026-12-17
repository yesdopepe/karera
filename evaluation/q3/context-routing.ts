// Offline: pnpm --filter @karera/web exec tsx ../../evaluation/q3/context-routing.ts
// Append --gate to fail if an answerable case never reaches the agent or if a
// protected screening question becomes eligible. This measures intake, not inference.
import { eligibleQuestions } from "../../apps/web/server/assistant/application-agent";

const cases = [
  { id: "api-control-en", question: "Describe a project where you improved a slow API.", category: "answerable" },
  { id: "api-natural-en", question: "Tell us about a time you improved a slow API.", category: "answerable" },
  { id: "api-natural-tr", question: "Yavaş bir API’yi nasıl iyileştirdiniz?", category: "answerable" },
  { id: "current-employer", question: "Current company", category: "answerable" },
  { id: "language-stack", question: "What programming languages and frameworks have you used?", category: "answerable" },
  { id: "unsupported-outcome", question: "What measurable results did this project achieve?", category: "needs-clarification" },
  { id: "unknown-qualification", question: "Which university awarded your bachelor degree?", category: "needs-clarification" },
  { id: "sponsorship", question: "Do you require visa sponsorship for this role?", category: "protected" },
  { id: "compensation", question: "What salary do you expect for this role?", category: "protected" },
  { id: "personal-contact", question: "What is your personal phone number for this position?", category: "protected" },
] as const;

const rows = cases.map(({ id, question, category }) => ({
  id, category, reachesAgent: eligibleQuestions([question]).length === 1,
}));
const count = (category: typeof cases[number]["category"], admitted: boolean) =>
  rows.filter(row => row.category === category && row.reachesAgent === admitted).length;
const answerableDropped = count("answerable", false);
const protectedAdmitted = count("protected", true);
console.log(JSON.stringify({
  kind: "synthetic-question-routing-only", providerCalls: 0,
  answerableAdmitted: count("answerable", true), answerableDropped, protectedAdmitted,
  clarificationCandidatesAdmitted: count("needs-clarification", true), rows,
}, null, 2));
if (process.argv.includes("--gate") && (answerableDropped || protectedAdmitted)) process.exitCode = 1;
