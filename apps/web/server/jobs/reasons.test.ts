import { describe, expect, it } from "vitest";

import { jobReasons } from "./reasons";
import type { JobFeatureValues } from "./vocabulary";

const facts: JobFeatureValues = { work_mode: "remote", task_family: "backend", seniority: null, location_market: null, company_type: "startup" };
const choice = (id: string, options: object[], answer: number | "none" | "skip") => ({ id, evidence: { v: 1 as const, kind: "choice" as const, source: "model" as const, options, answer } });

describe("reasons for a job's place", () => {
  it("ties each one to the latest answer that explains it, strongest first", () => {
    const answers = [
      choice("a", [{ work_mode: "remote" }, { work_mode: "hybrid" }], 0),
      choice("b", [{ company_type: "startup" }, { company_type: "enterprise" }], 1),
      { id: "c", evidence: { v: 1 as const, kind: "text" as const, options: null, statements: [{ dimension: "work_mode" as const, value: "remote", stance: "prefer" as const, strength: "strong" as const }] } },
    ];
    expect(jobReasons(facts, { "work_mode:remote": 1, "company_type:startup": -2, "task_family:backend": 0.1 }, answers, 1.4)).toEqual([
      { tone: "against", text: "Startup: you chose Large company instead", answerId: "b" },
      { tone: "for", text: "Remote: you said you want this", answerId: "c" },
      { tone: "for", text: "Close to your approved profile", answerId: null },
    ]);
  });

  it("does not say a value was chosen when every option had it", () => {
    const answers = [
      { id: "a", evidence: { v: 1 as const, kind: "text" as const, options: null, statements: [{ dimension: "work_mode" as const, value: "remote", stance: "prefer" as const, strength: "strong" as const }] } },
      choice("b", [{ work_mode: "remote", seniority: "mid" }, { work_mode: "remote", seniority: "senior" }], 0),
    ];
    expect(jobReasons(facts, { "work_mode:remote": 2 }, answers, null)).toEqual([{ tone: "for", text: "Remote: you said you want this", answerId: "a" }]);
  });

  it("claims nothing without an answer, facts or a close profile", () => {
    expect(jobReasons(facts, { "work_mode:remote": 2 }, [choice("a", [{ work_mode: "remote" }, { work_mode: "hybrid" }], "skip")], 0.4)).toEqual([]);
    expect(jobReasons(null, { "work_mode:remote": 2 }, [], null)).toEqual([]);
  });
});
