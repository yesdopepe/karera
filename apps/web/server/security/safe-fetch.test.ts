import { describe, expect, it, vi } from "vitest";
import { checkPublicUrl, createSafeFetch, isPublicAddress, type SafeTransport } from "./safe-fetch";

const publicHost = { address: "93.184.215.14", family: 4 };
const page = (text = "<p>ok</p>") => ({ status: 200, contentType: "text/html; charset=utf-8", bytes: Buffer.from(text) });

describe("SSRF guard", () => {
  it.each([
    "http://example.com/", "file:///etc/passwd", "ftp://example.com", "https://user:pw@example.com/", "https://example.com:8443/",
    "https://localhost/", "https://db.internal/", "https://printer.local/", "https://intranet/", "https://localhost./", "not a url",
  ])("refuses the URL %s", (url) => expect(() => checkPublicUrl(url)).toThrow(/blocked/));

  it.each([
    "https://127.0.0.1/", "https://2130706433/", "https://0x7f.1/", "https://10.0.0.5/", "https://169.254.169.254/latest/meta-data/",
    "https://192.168.1.1/", "https://172.31.255.255/", "https://100.64.0.1/", "https://0.0.0.0/", "https://[::1]/", "https://[::ffff:127.0.0.1]/",
    "https://[fe80::1]/", "https://[fc00::1]/", "https://[64:ff9b::7f00:1]/", "https://[2002:7f00:1::]/",
  ])("refuses the internal address %s", (url) => expect(() => checkPublicUrl(url)).toThrow(/blocked_address/));

  it("accepts public addresses only", () => {
    expect(isPublicAddress("93.184.215.14")).toBe(true);
    expect(isPublicAddress("2606:2800:21f:cb07:6820:80da:af6b:8b2c")).toBe(true);
    expect(isPublicAddress("nonsense")).toBe(false);
  });

  it("refuses a public name that resolves to any private address", async () => {
    const transport = vi.fn<SafeTransport>(async () => page());
    const fetcher = createSafeFetch({ resolve: async () => [publicHost, { address: "10.1.2.3", family: 4 }], transport });
    await expect(fetcher("https://rebind.example.com/")).rejects.toMatchObject({ code: "blocked_address" });
    expect(transport).not.toHaveBeenCalled();
  });

  it("connects only to the address that was checked", async () => {
    const resolve = vi.fn(async () => [publicHost]);
    const transport = vi.fn<SafeTransport>(async () => page());
    await createSafeFetch({ resolve, transport })("https://example.com/a#part");
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(transport.mock.calls[0]![1]).toEqual([publicHost]);
    expect(transport.mock.calls[0]![0].href).toBe("https://example.com/a");
  });

  it("repeats every check on a redirect", async () => {
    const transport = vi.fn<SafeTransport>(async () => ({ status: 302, location: "https://169.254.169.254/", contentType: "", bytes: Buffer.alloc(0) }));
    await expect(createSafeFetch({ resolve: async () => [publicHost], transport })("https://example.com/"))
      .rejects.toMatchObject({ code: "blocked_address" });
    expect(transport).toHaveBeenCalledTimes(1);
  });

  it("stops redirect loops, wrong types, error pages and hosts outside the caller's scope", async () => {
    const make = (transport: SafeTransport) => createSafeFetch({ resolve: async () => [publicHost], transport });
    await expect(make(async () => ({ status: 301, location: "/again", contentType: "", bytes: Buffer.alloc(0) }))("https://example.com/"))
      .rejects.toMatchObject({ code: "too_many_redirects" });
    await expect(make(async () => ({ ...page(), contentType: "application/pdf" }))("https://example.com/")).rejects.toMatchObject({ code: "unsupported_type" });
    await expect(make(async () => ({ ...page(), status: 404 }))("https://example.com/")).rejects.toMatchObject({ code: "http_error", status: 404 });
    await expect(make(async () => page())("https://example.com/", { allowHost: (host) => host === "other.com" })).rejects.toMatchObject({ code: "blocked_url" });
  });

  it("hides transport details and times out slow DNS", async () => {
    await expect(createSafeFetch({ resolve: async () => [publicHost], transport: async () => { throw new Error("secret 10.0.0.1"); } })("https://example.com/"))
      .rejects.toMatchObject({ code: "network_error", message: expect.not.stringContaining("secret") });
    await expect(createSafeFetch({ resolve: () => new Promise(() => {}) })("https://example.com/", { timeoutMs: 20 }))
      .rejects.toMatchObject({ code: "timeout" });
  });
});
