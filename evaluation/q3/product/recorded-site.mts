import { createServer } from "node:https";
import type { AddressInfo } from "node:net";
import { gunzipSync, gzipSync } from "node:zlib";
import { mkdir, readFile, writeFile } from "node:fs/promises";

import type { BrowserSettings } from "../../../apps/web/server/applications/browser/session";
import { selfSignedCertificate } from "../../../apps/web/server/applications/browser/test-fixtures/certificate";

type Reply = { status: number; headers: Record<string, string>; body: string };
type Recording = Record<string, Reply>;
const folder = new URL("./.capture/", import.meta.url);
const file = (id: string) => new URL(id.replace(/[^A-Za-z0-9-]/g, "_") + ".json.gz", folder);
const kept = ["content-type", "location", "access-control-allow-origin", "cache-control"];

/**
 * A local HTTPS server that the product's browser takes for the provider. While
 * recording it passes on GET requests only. While replaying it answers from the
 * recording and never opens a connection, so a filled form cannot leave this computer.
 */
export async function recordedSite() {
  let recording: Recording = {};
  let online = false;
  const seen = { writes: [] as string[], missing: [] as string[] };

  async function answer(method: string, host: string, path: string): Promise<Reply> {
    const key = host + path;
    if (method === "OPTIONS") return { status: 200, headers: { "access-control-allow-origin": "*", "access-control-allow-headers": "*" }, body: "" };
    if (method !== "GET" && method !== "HEAD") {
      seen.writes.push(`${method} ${host}${path.split("?")[0]!}`);
      return { status: 503, headers: {}, body: "" };
    }
    const known = recording[key] ?? handMadeLookup(host, path);
    if (known) return known;
    if (!online) { seen.missing.push(host + path.split("?")[0]!); return { status: 404, headers: {}, body: "" }; }
    const response = await fetch("https://" + key, {
      redirect: "manual", signal: AbortSignal.timeout(20_000),
      headers: { "User-Agent": "form-structure-check/1 (read-only)", Accept: "text/html,application/json,*/*", "Accept-Language": "en-US" },
    });
    const headers = Object.fromEntries(kept.flatMap((name) => { const value = response.headers.get(name); return value ? [[name, value]] : []; }));
    return recording[key] = { status: response.status, headers, body: Buffer.from(await response.arrayBuffer()).toString("base64") };
  }

  const { fingerprint, key, cert } = selfSignedCertificate();
  const server = createServer({ key, cert }, (request, response) => {
    request.resume();
    void answer(request.method ?? "GET", request.headers.host ?? "", request.url ?? "/").then(({ status, headers, body }) => {
      response.writeHead(status, { "access-control-allow-origin": "*", ...headers });
      response.end(request.method === "HEAD" ? undefined : Buffer.from(body, "base64"));
    }).catch(() => response.destroy());
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const settings: BrowserSettings = {
    resolve: () => Promise.resolve("127.0.0.1:" + (server.address() as AddressInfo).port), trustedTestKey: fingerprint,
  };
  return {
    settings, seen,
    startRecording() { recording = {}; online = true; seen.writes = []; seen.missing = []; },
    async save(id: string) {
      online = false;
      await mkdir(folder, { recursive: true });
      await writeFile(file(id), gzipSync(JSON.stringify(recording)));
    },
    async replay(id: string) {
      online = false; seen.writes = []; seen.missing = [];
      recording = JSON.parse(gunzipSync(await readFile(file(id))).toString("utf8")) as Recording;
    },
    async close() { server.closeAllConnections(); await new Promise((resolve) => server.close(resolve)); },
  };
}

/** The city and school searches need a key or a real visitor, so they were not recorded. These replies are invented. */
function handMadeLookup(host: string, path: string): Reply | null {
  const url = new URL("https://" + host + path);
  const json = (value: unknown): Reply => ({ status: 200, headers: { "content-type": "application/json" }, body: Buffer.from(JSON.stringify(value)).toString("base64") });
  const term = (url.searchParams.get("text") ?? url.searchParams.get("term") ?? "").toLowerCase();
  const matching = (names: string[]) => names.filter((name) => term !== "" && name.toLowerCase().startsWith(term));
  if (host === "api-geocode-earth-proxy.greenhouse.io") {
    return json({ type: "FeatureCollection", features: matching(["Istanbul, Turkey"]).map((label) => ({
      type: "Feature", geometry: { type: "Point", coordinates: [28.97, 41.01] }, properties: { id: "1", gid: "test:1", name: "Istanbul", label, country: "Turkey", layer: "locality" },
    })) });
  }
  if (host === "boards.greenhouse.io" && url.pathname.includes("/education/")) {
    const names = url.pathname.endsWith("schools") ? ["Karera Üniversitesi"] : url.pathname.endsWith("degrees") ? ["Bachelor's Degree", "Master's Degree"] : ["Mathematics"];
    const items = matching(names).map((text, index) => ({ id: index + 1, text }));
    return json({ items, meta: { total_count: items.length, per_page: 100 } });
  }
  if (/^jobs\.(?:eu\.)?lever\.co$/.test(host) && url.pathname === "/searchLocations") return json(matching(["Istanbul, Turkey"]).map((name) => ({ name, id: "1" })));
  return null;
}
