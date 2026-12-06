// Public board allowlist shared by discovery, the read adapter, and the review link.
export const leverBoards = {
  getmidas: { company: "Midas", postingHost: "jobs.lever.co", apiHost: "api.lever.co" },
  commencis: { company: "Commencis", postingHost: "jobs.lever.co", apiHost: "api.lever.co" },
} as const;

export type LeverBoard = keyof typeof leverBoards;

export function isLeverBoard(value: string): value is LeverBoard {
  return Object.hasOwn(leverBoards, value);
}

export function isLeverPostingId(value: string): boolean {
  return value.length === 36 && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value);
}

export function leverPostingUrl(value: unknown, board: LeverBoard, id: string): string | null {
  if (typeof value !== "string" || value.length > 2_048 || !isLeverPostingId(id)) return null;
  try {
    const url = new URL(value);
    const path = `/${board}/${id}`;
    if (url.protocol !== "https:" || url.hostname !== leverBoards[board].postingHost ||
        url.username || url.password || url.port || url.pathname.replace(/\/$/, "") !== path) return null;
    return `https://${leverBoards[board].postingHost}${path}`;
  } catch {
    return null;
  }
}
