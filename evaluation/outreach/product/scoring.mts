/** One checked statement. `human` stays null until a person fills it in, and always wins over the model. */
export type Statement = {
  id: string; from: "research" | "draft"; text: string; quotes: string[]; url: string | null;
  quotesInSavedPage: boolean; model: boolean | null; human: boolean | null;
};
export type Suggestion = { kind: "contact" | "channel"; label: string; url: string | null };
export type Observation = {
  id: string; company: string; role: string; status: string; problem: string | null; seconds: number; pagesRead: number;
  statements: Statement[]; draft: "written" | "not_written"; draftProblem: string | null; removedSentences: number;
  suggestions: Suggestion[];
  /** How often the second model turned down a statement shown with the wrong quote. */
  wrongQuotes: { judged: number; rejected: number };
  /** Is one of the first suggestions suitable? A person's answer. */
  humanSuitable: boolean | null;
};
export type CampaignFaults = { passed: number; total: number; firstEmails: { people: number; mostPerPerson: number } };

const share = (count: number, of: number) => ({ count, of, rate: of ? Math.round((count / of) * 10_000) / 10_000 : null });

/** The same page with or without "www", a language prefix, a fragment or a closing slash. */
export function samePage(a: string, b: string): boolean {
  const key = (value: string) => {
    const url = new URL(value);
    return url.hostname.replace(/^www\./, "") + url.pathname.replace(/^\/[a-z]{2}(?:-[a-z]{2})?(?=\/)/i, "").replace(/\/+$/, "").toLowerCase();
  };
  return key(a) === key(b);
}

export const labelledChannelShown = (observation: Observation, labelled: readonly string[], first = 3): boolean =>
  (["contact", "channel"] as const).some((kind) => observation.suggestions.filter((item) => item.kind === kind).slice(0, first)
    .some(({ url }) => url !== null && labelled.some((wanted) => samePage(url, wanted))));

export function summarize(observations: readonly Observation[], channels: Readonly<Record<string, readonly string[]>>, faults: CampaignFaults | null) {
  const support = (from: Statement["from"]) => {
    const rows = observations.flatMap(({ statements }) => statements).filter((item) => item.from === from);
    const judged = rows.filter(({ model }) => model !== null);
    const reviewed = rows.filter(({ human }) => human !== null);
    return {
      statements: rows.length, quoteFoundInSavedPage: share(rows.filter((item) => item.quotesInSavedPage).length, rows.length),
      supportedAccordingToSecondModel: share(judged.filter((item) => item.model).length, judged.length),
      supportedAccordingToPerson: share(reviewed.filter((item) => item.human).length, reviewed.length),
    };
  };
  const labelled = observations.filter(({ id }) => channels[id]?.length);
  const reviewed = observations.filter(({ humanSuitable }) => humanSuitable !== null);
  return {
    cases: observations.length, researched: share(observations.filter(({ status }) => status === "ready").length, observations.length),
    draftsWritten: share(observations.filter(({ draft }) => draft === "written").length, observations.length),
    researchStatements: support("research"), draftStatements: support("draft"),
    secondModelRejectsWrongQuotes: share(observations.reduce((total, item) => total + item.wrongQuotes.rejected, 0), observations.reduce((total, item) => total + item.wrongQuotes.judged, 0)),
    withAnySuggestion: share(observations.filter(({ suggestions }) => suggestions.length).length, observations.length),
    labelledChannelAmongFirstThree: share(labelled.filter((item) => labelledChannelShown(item, channels[item.id]!)).length, labelled.length),
    suitableAccordingToPerson: share(reviewed.filter((item) => item.humanSuitable).length, reviewed.length),
    firstEmails: faults && { people: faults.firstEmails.people, mostPerPerson: faults.firstEmails.mostPerPerson, duplicates: faults.firstEmails.mostPerPerson > 1, faultCasesPassed: share(faults.passed, faults.total) },
  };
}
