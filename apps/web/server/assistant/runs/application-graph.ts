import { Annotation, Command, END, START, StateGraph, interrupt } from "@langchain/langgraph";
import type { BaseCheckpointSaver } from "@langchain/langgraph";
import { z } from "zod";
import { blankDraft, buildReview } from "../../../app/account/application-preview/greenhouse/answers";
import { applicationPreviewHref } from "../../../app/account/leads/search-state";
import { readProjectDraftCount, type CareerReadTools } from "../agent";
import { leverBoards } from "../../leads/lever-boards";

const filter = z.string().trim().max(80).refine((value) => !/[\p{Cc}\p{Cf}]/u.test(value));
const locationAnswer = z.object({ location: filter }).strict();

export const applicationGoal = z.object({
  role: filter.min(1),
  // null means unanswered; empty means the user explicitly accepts any location.
  location: filter.nullable(),
}).strict();

export type ApplicationGoal = z.infer<typeof applicationGoal>;
export type ReviewArtifact = {
  id: string;
  jobId: string;
  title: string;
  source: string;
  preparedCount: number;
  // Historical only; absent in old checkpoints and when the optional read failed.
  projectDraftCountAtPreparation?: number;
  outstandingRequired: string[];
};
type SelectedPosting = { jobId: string; source: string };
type SearchOutcome = "match" | "no_supported_match" | "sources_unavailable";
type PrepareOutcome = "review_ready" | "posting_unavailable";

const boardSources = [
  { company: "GitLab", provider: "Greenhouse", url: "https://job-boards.greenhouse.io/gitlab" },
  ...Object.entries(leverBoards).map(([slug, board]) => ({
    company: board.company, provider: "Lever", url: `https://${board.postingHost}/${slug}`,
  })),
] as const;

export type ReadSource = (typeof boardSources)[number] & { status: "ok" | "unavailable" };

function publicSources(sources: Awaited<ReturnType<CareerReadTools["searchJobs"]>>["sources"]): ReadSource[] {
  return boardSources.flatMap((board) => {
    const observed = sources.find((source) => source.url === board.url && source.provider === board.provider);
    return observed ? [{ ...board, status: observed.status }] : [];
  });
}

// LangGraph can checkpoint thrown errors. Never propagate a tool's original
// exceptions across this boundary: they could contain profile or transport data.
async function safeRead<T>(read: () => Promise<T>, message: string): Promise<T> {
  try {
    return await read();
  } catch {
    throw new Error(message);
  }
}

const State = Annotation.Root({
  goal: Annotation<ApplicationGoal>(),
  selection: Annotation<SelectedPosting | null>(),
  searchOutcome: Annotation<SearchOutcome>(),
  searchSources: Annotation<ReadSource[]>(),
  prepareOutcome: Annotation<PrepareOutcome>(),
  review: Annotation<ReviewArtifact>(),
});

function supportedPosting(job: Awaited<ReturnType<CareerReadTools["searchJobs"]>>["jobs"][number]): SelectedPosting | null {
  const href = applicationPreviewHref(job);
  if (!href) return null;
  const id = href.split("/").at(-1);
  if (!id) return null;
  return { jobId: id, source: "https://job-boards.greenhouse.io/gitlab/jobs/" + id };
}

export function createApplicationGraph(tools: CareerReadTools, checkpointer: BaseCheckpointSaver) {
  return new StateGraph(State)
    .addNode("clarify", (state) => {
      if (state.goal.location !== null) return {};
      // The interrupting node can replay. It has no I/O before interrupt().
      const response = locationAnswer.parse(interrupt({ type: "location", question: "Where should I look for jobs?" }));
      return { goal: { ...state.goal, location: response.location } };
    })
    .addNode("search", async (state) => {
      if (state.goal.location === null) throw new Error("Location was not resolved");
      const query = { keyword: state.goal.role === "any role" ? "" : state.goal.role, location: state.goal.location };
      const observed = await safeRead(() => tools.searchJobs(query), "Job board read interrupted");
      const searchSources = publicSources(observed.sources);
      if (!observed.sources.some((source) => source.status === "ok")) {
        return { searchOutcome: "sources_unavailable" as const, selection: null, searchSources };
      }
      const selection = observed.jobs.map(supportedPosting).find(Boolean) ?? null;
      return { selection, searchSources, searchOutcome: selection ? "match" as const : "no_supported_match" as const };
    })
    .addNode("prepare", async (state, config) => {
      if (!state.selection) throw new Error("No authorized posting was selected");
      const { jobId, source } = state.selection;
      const job = await safeRead(async () => {
        const observed = await tools.inspectApplication(jobId);
        // A failed read is not evidence that the form is gone or lacks questions.
        // Leave this node unfinished so explicit resume reuses the same selection.
        if (observed.status === "unavailable") throw new Error("Application questions unavailable");
        return observed;
      }, "Application questions read interrupted");
      if (job.status !== "ready" || !job.questions.length) return { prepareOutcome: "posting_unavailable" as const };
      const [contact, draftCount] = await Promise.all([
        safeRead(() => tools.approvedContact(), "Approved profile read interrupted"),
        readProjectDraftCount(job.questions, tools),
      ]);
      const fields = buildReview(job.questions, contact ?? blankDraft);
      const id = z.uuid().parse(config.configurable?.thread_id);
      // Only public source metadata and the result of mapping are checkpointed.
      // Do not store raw contact values, file uploads, CV text, or question answers.
      return {
        prepareOutcome: "review_ready" as const,
        review: {
          id, jobId, title: job.title, source,
          preparedCount: fields.ready,
          ...(draftCount === undefined ? {} : { projectDraftCountAtPreparation: draftCount }),
          outstandingRequired: fields.answers.filter((a) => a.required && a.state !== "ready").map((a) => a.label),
        },
      };
    })
    .addEdge(START, "clarify")
    .addEdge("clarify", "search")
    .addConditionalEdges("search", (state) => state.selection ? "prepare" as const : END, ["prepare", END])
    .addEdge("prepare", END)
    .compile({ checkpointer });
}

export async function startApplication(
  graph: ReturnType<typeof createApplicationGraph>, threadId: string, goal: ApplicationGoal,
) {
  return graph.invoke({ goal: applicationGoal.parse(goal) }, { configurable: { thread_id: z.uuid().parse(threadId) }, durability: "sync" });
}

export async function resumeApplication(
  graph: ReturnType<typeof createApplicationGraph>, threadId: string, location: string,
) {
  // Validate before the graph sees input. No retries or replaying another action.
  const answer = locationAnswer.parse({ location });
  return graph.invoke(new Command({ resume: answer }), { configurable: { thread_id: z.uuid().parse(threadId) }, durability: "sync" });
}
