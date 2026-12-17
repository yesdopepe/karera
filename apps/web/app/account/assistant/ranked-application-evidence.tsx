"use client";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";

type Evidence = { scope: string; capability: string };
type State = {
  evidence: Evidence | null;
  setApplicationEvidence(scope: string, capability: string): void;
  clearApplicationEvidence(): void;
};
const empty: State = {
  evidence: null, setApplicationEvidence: () => {}, clearApplicationEvidence: () => {},
};
const Context = createContext<State>(empty);

/** No URL, saved chat, browser storage or cross-tab transfer. */
export function RankedApplicationEvidenceProvider({ children }: { children: ReactNode }) {
  const [evidence, setEvidence] = useState<Evidence | null>(null);
  const setApplicationEvidence = useCallback((scope: string, capability: string) => {
    setEvidence({ scope, capability });
  }, []);
  const clearApplicationEvidence = useCallback(() => setEvidence(null), []);
  const value = useMemo(() => ({ evidence, setApplicationEvidence, clearApplicationEvidence }),
    [evidence, setApplicationEvidence, clearApplicationEvidence]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useRankedApplicationEvidence() {
  return useContext(Context);
}
