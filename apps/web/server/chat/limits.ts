/** What one answer may cost. Reaching a limit ends the answer with a plain sentence, never with an invented one. */
export const limits = {
  /** Model calls in one turn. The last one gets no tools, so it has to answer. */
  rounds: 8,
  toolCalls: 14,
  callsPerRound: 6,
  replyTokens: 1_500,
  /** Input and output of all calls together. About three US cents at most with the default model. */
  tokens: 150_000,
  ms: 170_000,
} as const;

const hour = 3_600;
export const turnPolicy = { purpose: "chat_turn", limit: 60, windowSeconds: hour } as const;
export const modelPolicy = { purpose: "chat_model", limit: 500, windowSeconds: 24 * hour } as const;

/** Where the agent keeps the state of an unfinished turn. */
export const checkpointSchema = "karera_agent";
