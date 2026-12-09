// Keep every emitted field derived from fixed labels and numeric counts.
// Do not pass a DB row or Error through to the log sink.
const interval = 15_000;
const maxBackoff = 60_000;
export const failureSql = `select
 (select count(*)::int from public.workflows where status = 'failed') as workflows,
 (select count(*)::int from public.messages where status = 'failed') as messages,
 (select count(*)::int from public.applications where status = 'failed') as applications`;

export function createOperationsObserver(query, log) {
  let previous = "";
  let failures = 0;
  let lastSuccess = -Infinity;
  return {
    ready: (now) => failures === 0 && now - lastSuccess <= interval * 2,
    async poll(now) {
      try {
        const { rows: [row] } = await query(failureSql);
        const counts = { workflows: row.workflows, messages: row.messages, applications: row.applications };
        if (Object.values(counts).some((v) => !Number.isSafeInteger(v) || v < 0)) throw Error("invalid count");
        const current = JSON.stringify(counts);
        if (current !== previous || failures) log({ event: "failed_work_totals", counts });
        previous = current;
        lastSuccess = now;
        failures = 0;
        return interval;
      } catch {
        failures++;
        const retryMs = Math.min(maxBackoff, interval * 2 ** Math.min(failures - 1, 2));
        log({ event: "failed_work_observation_unavailable", retryMs });
        return retryMs;
      }
    },
  };
}
