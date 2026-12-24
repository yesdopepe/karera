type Person = { email: string; password: string; label: string; campaigns: number };
type Budget = { people: number; rounds: number; pauseMs?: number; secondsBetweenSignIns?: number; maxP95Ms: Record<string, number> };
type Recorder = { timeoutMs: number; time: (route: string, ms: number) => void; fail: (what: string) => void };
type Report = { passed: boolean; failures: string[]; routes: { route: string; requests: number; expected: number; p95Ms: number | null; limitMs: number; ok: boolean }[] };

export function p95(values: number[]): number | null;
export function report(samples: Record<string, number[]>, failures: string[], budget: Budget): Report;
export function visitor(origin: string, person: Person, record: Recorder): { signIn: () => Promise<string | null>; round: (answered: number) => Promise<void> };
export function measure(input: { origin: string; people: Person[]; budget: Budget }): Promise<Report>;
