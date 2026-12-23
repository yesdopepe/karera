import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = fileURLToPath(new URL("../..", import.meta.url));

const config: NextConfig = {
  poweredByHeader: false,
  // A small server folder for the container image, with only the files it uses.
  output: "standalone",
  outputFileTracingRoot: root,
  turbopack: { root },
  // proxy.ts covers every other response.
  async headers() {
    return [{ source: "/_next/static/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" }, { key: "Cross-Origin-Resource-Policy", value: "same-origin" },
    ] }];
  },
};

export default config;
