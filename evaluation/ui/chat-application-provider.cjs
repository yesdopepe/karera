// Explicitly disposable fixture for browser → app → model transport only.
if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1") throw Error("Disposable fixtures only");
require("../../apps/web/scripts/career-agent-http-fixtures.cjs");
const upstream = globalThis.fetch;
const url = "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs/6543219874?questions=true";
const project = "Built a dashboard for volunteer shifts.";
const question = "Describe a project you built.";
const unexplained = "Which tools powered your project?";
globalThis.fetch = async (request, init) => {
  const value = request instanceof Request ? request.url : String(request);
  if (value === url) {
    const result = await (await upstream(request, init)).json();
    return Response.json({ ...result, questions: [...result.questions, question, unexplained].map((row, i) => typeof row === "string"
      ? { label: row, required: true, fields: [{ type: "textarea", name: "question_70" + i }] }
      : row) });
  }
  if (value !== "https://api.together.ai/v1/chat/completions") return upstream(request, init);
  const headers = new Headers(init?.headers);
  if (init?.method !== "POST" || init.redirect !== "error" || headers.get("authorization") !== "Bearer fixture-only") {
    throw Error("Non-fixture provider request");
  }
  const { messages, model } = JSON.parse(String(init.body));
  if (model !== "fixture/chat-application") throw Error("Wrong model");
  const payload = JSON.parse(messages[1].content);
  let content;
  if (payload.blocks) {
    if (JSON.stringify(payload.blocks) !== JSON.stringify([{ id: "selected-excerpt", text: "Volunteer Scheduler. " + project }])) throw Error("Unexpected excerpt");
    const sourced = value => ({ value, evidence: { blockId: "selected-excerpt", quote: value } });
    content = { schemaVersion: 1, records: [{ kind: "project", name: sourced("Volunteer Scheduler"), contribution: sourced(project) }] };
  } else if (payload.available) {
    if (JSON.stringify(payload.questions) !== JSON.stringify([question, unexplained])) throw Error("Unexpected question list");
    content = { steps: [{ index: 0, fields: ["project"] }, { index: 1, fields: ["skills"] }] };
  } else if (payload.retrieved) {
    if (JSON.stringify(payload.retrieved) !== JSON.stringify([{ index: 0, question, evidence: { project } }])) throw Error("Unexpected evidence");
    content = { drafts: [{ index: 0, sources: ["project"] }] };
  } else throw Error("Unexpected provider action");
  return Response.json({ choices: [{ finish_reason: "stop", message: { content: JSON.stringify(content) } }] });
};
