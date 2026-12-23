import { createServer } from "node:http";
import { connect, type AddressInfo, type Socket } from "node:net";
import type { Duplex } from "node:stream";

/** Splits "address" or "address:port". Only the local test server uses another port than 443. */
function endpoint(value: string): { host: string; port: number } {
  const match = /^(\d+\.\d+\.\d+\.\d+):(\d+)$/.exec(value);
  return match ? { host: match[1]!, port: Number(match[2]) } : { host: value, port: 443 };
}

/**
 * The browser's only way out. Each allowed name goes to the address that was
 * checked when the visit began, and every other name is refused.
 *
 * It also makes "submit once" true on the wire. When a connection drops before a
 * reply, Chrome quietly sends the same request again on a new one, even a form
 * submission, and page scripts never see it. After `holdRepeats`, one connection
 * to that host may be open, and any other waits until a reply has arrived.
 */
export async function openTunnel(addresses: ReadonlyMap<string, string>) {
  const open = new Map<Duplex, string>();
  let held: { host: string; used: boolean; waiting: (() => void)[] } | null = null;

  const server = createServer((_request, response) => { response.writeHead(403).end(); });
  server.on("connect", (request, client: Duplex, head: Buffer) => {
    const [host = "", port] = (request.url ?? "").toLowerCase().split(":");
    const address = port === "443" ? addresses.get(host) : undefined;
    client.on("error", () => client.destroy());
    if (!address) { client.end("HTTP/1.1 403 Forbidden\r\n\r\n"); return; }
    open.set(client, host);
    let upstream: Socket | null = null;
    client.once("close", () => { open.delete(client); upstream?.destroy(); });
    const start = () => {
      if (client.destroyed) return;
      upstream = connect(endpoint(address), () => {
        client.write("HTTP/1.1 200 Connection Established\r\n\r\n");
        if (head.length) upstream!.write(head);
        client.pipe(upstream!).pipe(client);
      });
      upstream.on("error", () => client.destroy());
      upstream.once("close", () => client.destroy());
    };
    if (held?.host !== host) return start();
    if (held.used) { held.waiting.push(start); return; }
    held.used = true;
    start();
  });
  await new Promise<void>((resolve, reject) => { server.once("error", reject).listen(0, "127.0.0.1", resolve); });

  return {
    url: "http://127.0.0.1:" + (server.address() as AddressInfo).port,
    holdRepeats(host: string) {
      held = { host, used: false, waiting: [] };
      // Older connections could carry a copy, so the submission starts on a new one.
      for (const [client, name] of open) if (name === host) client.destroy();
    },
    release() {
      const waiting = held?.waiting ?? [];
      held = null;
      waiting.forEach((start) => start());
    },
    close() {
      held = null;
      for (const client of open.keys()) client.destroy();
      server.close();
    },
  };
}
export type Tunnel = Awaited<ReturnType<typeof openTunnel>>;
