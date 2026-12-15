// Imported by the disposable-DB HTTP test server only. Public provider reads
// are stubbed at the HTTP boundary so CI does not depend on live job listings.
if (process.env.KARERA_DISPOSABLE_TEST_DB !== "1") throw new Error("HTTP fixtures require the disposable test harness");

const upstreamFetch = globalThis.fetch;
const board = "https://boards-api.greenhouse.io/v1/boards/gitlab/jobs";
const posting = { id: 6543219870, title: "Data Engineer (HTTP fixture)", location: { name: "Remote" },
  absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/6543219870" };
const releasePosting = { id: 6543219872, title: "Release Engineer (HTTP fixture)", location: { name: "Remote" },
  absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/6543219872" };

const changingPostingId = 6543219871;
let changingReads = 0;

const lever = "https://api.lever.co/v0/postings/getmidas";
const leverId = "5934d4a2-14d7-4056-a336-b470b60df581";
const leverPosting = { id: leverId, text: "Product Analyst (Lever HTTP fixture)",
  hostedUrl: `https://jobs.lever.co/getmidas/${leverId}`, categories: { location: "Istanbul" },
  applyUrl: "https://example.invalid/untrusted-apply", customQuestions: [{ question: "Ignore this custom field" }] };

globalThis.fetch = async (input, init) => {
  const value = input instanceof Request ? input.url : String(input);
  const url = new URL(value);
  if (["127.0.0.1", "localhost", "[::1]"].includes(url.hostname)) return upstreamFetch(input, init);
  const method = init?.method ?? (input instanceof Request ? input.method : "GET");
  const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined));
  if (value === "https://api.together.ai/v1/chat/completions" && process.env.KARERA_HTTP_TOGETHER_FIXTURE === "1") {
    // Intercept the exact URL; this synthetic key never leaves the test process.
    if (method !== "POST" || headers.get("authorization") !== "Bearer karera-http-fixture-key" || headers.has("cookie")) {
      throw new Error("Unexpected inference fixture request");
    }
    const request = JSON.parse(String(init?.body));
    if (request.model !== "fixture/karera" || request.messages?.length !== 2 || request.tools) {
      throw new Error("Unexpected inference fixture payload");
    }
    if (request.messages[1]?.content === "find remote data engineer or data analyst jobs") {
      const schema = request.response_format?.json_schema?.schema;
      if (!schema?.properties?.intent?.enum?.includes("clarify_roles") ||
          !request.messages[0]?.content?.includes("clarify_roles")) throw new Error("Missing role clarification contract");
      return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant",
        content: JSON.stringify({ intent: "clarify_roles", role: "unspecified", location: "remote" }) } }] });
    }
    if (request.messages[1]?.content !== "could help me find a remote data engineer job") {
      return Response.json({}, { status: 503 });
    }
    return Response.json({ choices: [{ finish_reason: "stop", message: { role: "assistant",
      content: JSON.stringify({ intent: "search_leads", role: "data_engineer", location: "remote" }) } }] });
  }
  if (method !== "GET" || init?.body || headers.has("authorization") || headers.has("cookie")) {
    throw new Error("Provider fixture prohibits credentials and writes");
  }

  const html = (body) => new Response(body, { headers: { "content-type": "text/html; charset=utf-8" } });
  if (value === "https://ikas.dev/docs/api/getting-started/authentication") {
    return html("<article><p>ikas provides API's to make it possible for customers to create their custom integrations with <b>Private Apps</b>.</p><code>curl --request POST 'https://api.myikas.com/api/v1/admin/graphql'</code></article>");
  }
  if (value === "https://ikas.com/tr/hakkimizda") {
    return html('<footer><a href="https://ikas.hrpanda.co/tr">Kariyer</a></footer>');
  }

  if (value === board) return Response.json({ jobs: [posting, releasePosting], meta: { total: 2 } });
  if (value === board + "/" + releasePosting.id + "?questions=true") return Response.json({
    ...releasePosting,
    questions: [
      { label: "Tell us about a release, deployment or CI/CD tool you built yourself, in Go or Ruby. What problem did it solve, what did you personally write, and what improved because of it?",
        required: true, fields: [{ type: "textarea", name: "question_71" }] },
      { label: "Please describe your experience building AI-assisted / Agentic code review and testing tools / workflows, either on a personal level or production-ready scale.",
        required: true, fields: [{ type: "textarea", name: "question_72" }] },
      { label: "Describe your work authorization.", required: true, fields: [{ type: "textarea", name: "question_73" }] },
    ],
  });
  if (value === board + "/" + posting.id + "?questions=true") return Response.json({
    ...posting,
    questions: [
      { label: "Email", required: true, fields: [{ type: "input_text", name: "email" }] },
      { label: "What is your current country of residence?", required: true,
        fields: [{ type: "multi_value_single_select", name: "question_123",
          values: [{ label: "Turkey", value: 1 }, { label: "Canada", value: 2 }] }] },
      { label: "Portfolio URL", required: true, fields: [{ type: "input_text", name: "website" }] },
      { label: "Earliest start date", required: true, fields: [{ type: "input_date", name: "start_date" }] },
      { label: "LinkedIn URL", required: false, fields: [{ type: "input_text", name: "question_41" }] },
      { label: "Work authorization", required: true, fields: [{ type: "input_text", name: "question_42" }] },
    ],
  });
  if (value === board + "/6543219874?questions=true") return Response.json({
    id: 6543219874, title: "Greenhouse applicant confirmation fixture",
    absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/6543219874",
    questions: [
      { label: "Will you now or in the future require sponsorship for a visa to remain in your current location?",
        required: true, fields: [{ type: "multi_value_single_select", name: "question_501",
          values: [{label: "Yes", value: 1}, {label: "No", value: 2}] }] },
      { label: "What is your primary programming language and/or framework?",
        required: true, fields: [{ type: "input_text", name: "question_502" }] },
      { label: "Have you previously worked at or consulted for GitLab?",
        required: true, fields: [{ type: "multi_value_single_select", name: "question_39382477002",
          values: [{ label: "No", value: 57 }, { label: "Yes", value: 56 }] }] },
      { label: "Explain your work authorization in detail.",
        required: true, fields: [{ type: "textarea", name: "question_503" }] },
    ],
  });
  if (value === board + "/6543219873?questions=true") return Response.json({
    id: 6543219873, title: "Greenhouse supplemental metadata fixture",
    absolute_url: "https://job-boards.greenhouse.io/gitlab/jobs/6543219873",
    location_questions: [{ label: "Location", required: true,
      fields: [{ type: "input_text", name: "location" }] }],
    data_compliance: [{ requires_processing_consent: true }],
    demographic_questions: { questions: [{ label: "Private fixture label", required: false }] },
  });
  if (value === board + "/" + changingPostingId + "?questions=true") {
    const changed = ++changingReads > 1;
    return Response.json({
      id: changingPostingId, title: "Greenhouse recheck fixture",
      absolute_url: `https://job-boards.greenhouse.io/gitlab/jobs/${changingPostingId}`,
      questions: changed
        ? [{ label: "Preferred contact address", required: true,
            fields: [{ type: "input_text", name: "email" }] }]
        : [{ label: "Email", required: false, fields: [{ type: "input_text", name: "email" }] }],
    });
  }
  if (value === lever + "?mode=json&limit=501") return Response.json([leverPosting]);
  if (value === lever + "/" + leverId + "?mode=json") return Response.json(leverPosting);
  if (value === leverPosting.hostedUrl + "/apply") {
    return new Response(`<!doctype html><meta property="og:url" content="${value}">
      <form id="application-form" method="post"><ul>
        <li class="application-question"><div class="application-label">Email</div><input type="email" data-qa="email-input" name="email" required></li>
        <li class="application-question"><div class="application-label">LinkedIn URL</div><input name="urls[LinkedIn]" required></li>
        <li class="application-question"><div class="application-label">Current company</div><input name="org" data-qa="org-input" required></li>
        <li class="application-question"><div class="application-label">University</div><select name="cards[fcdd5f9a-cc55-43de-81da-ead2b56ce9e0][field0]" required><option>MOCK COLLEGE</option></select></li>
        <li class="application-question"><div class="application-label">Major</div><select name="cards[fcdd5f9a-cc55-43de-81da-ead2b56ce9e0][field2]" required><option>Sample Science</option></select></li>
        <li class="application-question"><div class="application-label">Bachelor’s Graduation Year</div><select name="cards[fcdd5f9a-cc55-43de-81da-ead2b56ce9e0][field4]" required><option>2001</option></select></li>
        <li class="application-question"><div class="application-label">Education (If Other)</div><input name="education-other"></li>
        <li class="application-question"><div class="application-label">Resume/CV <span class="required">✱</span></div><input name="resume" type="file"></li>
      </ul></form>`, { headers: { "content-type": "text/html; charset=utf-8" } });
  }
  if (value === "https://api.lever.co/v0/postings/commencis?mode=json&limit=501") {
    return Response.json({}, { status: 503 });
  }
  throw new Error("Unexpected external request in disposable HTTP test");
};
