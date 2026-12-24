import { createSafeFetch } from "../../security/safe-fetch";

export type FakePage = string | { status: number; location?: string; type?: string; body?: string };

/** A website at the network boundary. Everything above it, including the URL checks, is the real code. */
export function fakeSite(pages: Record<string, FakePage>, resolve?: (host: string) => Promise<never> | undefined) {
  const requested: string[] = [];
  const fetcher = createSafeFetch({
    resolve: (host) => resolve?.(host) ?? Promise.resolve([{ address: "93.184.215.14", family: 4 }]),
    transport: (url) => {
      requested.push(url.href);
      const page = pages[url.href] ?? { status: 404 };
      const { status, location, type = "text/html", body = "" } = typeof page === "string" ? { status: 200, body: page } : page;
      return Promise.resolve({ status, location, contentType: type, bytes: Buffer.from(body) });
    },
  });
  return { fetcher, requested };
}

export const html = (body: string, head = "<title>Example Robotics</title>") => `<!doctype html><html lang="en"><head>${head}</head><body>${body}</body></html>`;
