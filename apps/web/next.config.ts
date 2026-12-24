import { fileURLToPath } from "node:url";
import type { NextConfig } from "next";

const root = fileURLToPath(new URL("../..", import.meta.url));

const config: NextConfig = {
  poweredByHeader: false,
  // A small server folder with only the files it uses. The container image asks for it;
  // elsewhere it would need permission to make links on Windows.
  output: process.env.KARERA_STANDALONE === "1" ? "standalone" : undefined,
  // The badge covers the sign-out button while developing.
  devIndicators: false,
  // The development server would print what people type, such as the text of a CV.
  logging: { serverFunctions: false },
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
