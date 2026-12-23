import type { IncomingMessage, ServerResponse } from "node:http";
import { createServer } from "node:https";
import type { AddressInfo } from "node:net";

import type { BrowserSettings } from "../session";
import { selfSignedCertificate } from "./certificate";
import { greenhouseConfirmation, greenhouseForm, leverConfirmation, leverForm, type FormVariant } from "./forms";

export type Submission = { host: string; path: string; body: string };
export type Reply = "accept" | "slow" | "lost" | "refuse" | "error";

/** Stands in for the provider's servers on this machine. The code under test uses the real addresses. */
export async function startProviderServer() {
  const state = {
    variant: {} as FormVariant, reply: "accept" as Reply,
    submissions: [] as Submission[], uploads: [] as string[], otherWrites: [] as string[], requested: [] as string[],
  };
  const read = async (request: IncomingMessage) => {
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(chunk as Buffer);
    return Buffer.concat(chunks).toString("utf8");
  };
  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const host = request.headers.host ?? "";
    const url = new URL(request.url ?? "/", "https://" + host);
    state.requested.push(`${request.method} ${host}${url.pathname}`);
    const send = (body: string, type = "text/html; charset=utf-8", status = 200) => {
      response.writeHead(status, { "Content-Type": type, "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*" });
      response.end(body);
    };
    const json = (value: unknown) => send(JSON.stringify(value), "application/json");
    const submission = async (accepted: () => void) => {
      const body = await read(request);
      state.submissions.push({ host, path: url.pathname, body });
      if (state.reply === "lost") { request.socket.destroy(); return; }
      if (state.reply === "refuse") return send("{}", "application/json", 422);
      if (state.reply === "error") return send("{}", "application/json", 503);
      if (state.reply === "slow") await new Promise((resolve) => setTimeout(resolve, 4_000));
      accepted();
    };
    if (request.method === "OPTIONS") return send("");
    if (request.method === "POST") {
      if (host.endsWith(".s3.amazonaws.com")) { state.uploads.push(await read(request)); return send("<PostResponse/>", "application/xml", 201); }
      if (host === "boards.greenhouse.io" && /^\/[^/]+\/jobs\/\d+$/.test(url.pathname)) return submission(() => json({ ok: true }));
      if (/^jobs\.(?:eu\.)?lever\.co$/.test(host) && url.pathname.endsWith("/apply")) {
        return submission(() => { response.writeHead(302, { Location: url.pathname.replace(/apply$/, "thanks") }); response.end(); });
      }
      state.otherWrites.push(host + url.pathname);
      await read(request);
      return json({ name: "Someone Else" });
    }
    const [board = "", second = "", third = "", fourth = ""] = url.pathname.split("/").filter(Boolean);
    if (host === "job-boards.greenhouse.io") {
      if (state.variant.elsewhere) { response.writeHead(302, { Location: "https://careers.example.com/jobs/" + third }); return response.end(); }
      if (state.variant.closed && second === "jobs") { response.writeHead(302, { Location: `/${board}?error=true` }); return response.end(); }
      if (second !== "jobs") return send("<h1>Current openings</h1>");
      return send(fourth === "confirmation" ? greenhouseConfirmation : greenhouseForm(board, third, state.variant));
    }
    if (host === "api-geocode-earth-proxy.greenhouse.io") {
      return json(/^ist/i.test(url.searchParams.get("text") ?? "") ? ["Istanbul, Istanbul, Turkey", "Istanbul Park, Texas, United States"] : []);
    }
    if (host === "boards.greenhouse.io" && url.pathname.includes("/education/")) {
      return json(url.pathname.endsWith("schools") ? ["Karera Üniversitesi", "Other"] : ["Bachelor's Degree", "Master's Degree"]);
    }
    if (host === "boards.greenhouse.io") return json({ url: "https://grnhse-prod-jben-us-east-1.s3.amazonaws.com", key: "uploads/synthetic" });
    if (/^jobs\.(?:eu\.)?lever\.co$/.test(host)) {
      if (board === "searchLocations") return json(/^ist/i.test(url.searchParams.get("text") ?? "") ? [{ name: "Istanbul, Turkey" }, { name: "Istres, France" }] : []);
      if (state.variant.closed) return send("<h1>Not found</h1>", undefined, 404);
      if (third === "thanks") return send(leverConfirmation);
      return send(leverForm(board, second, state.variant));
    }
    return send("", "text/plain", 404);
  };
  const { fingerprint, key, cert } = selfSignedCertificate();
  const server = createServer({ key, cert }, (request, response) => void handle(request, response).catch(() => response.destroy()));
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const { port } = server.address() as AddressInfo;
  const settings: BrowserSettings = {
    // Only this function parameter can point a provider's name at the local server.
    resolve: () => Promise.resolve("127.0.0.1:" + port),
    trustedTestKey: fingerprint,
  };
  return {
    state, settings,
    reset() { Object.assign(state, { variant: {}, reply: "accept", submissions: [], uploads: [], otherWrites: [], requested: [] }); },
    async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); },
  };
}
