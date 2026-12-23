import { generateOpenApiDocument } from "trpc-to-openapi";

import { appRouter } from "../trpc/routers/_app";

export const apiVersion = "1.0.0";

export function openApiDocument(origin: string) {
  return generateOpenApiDocument(appRouter, {
    title: "Karera API",
    version: apiVersion,
    baseUrl: origin + "/api/v1",
    description: "Read what Karera holds for you, and manage your signed-in devices. Sending email and submitting applications always need your approval in the app, so they are not part of this API.",
    tags: ["Service", "Account", "Jobs", "Applications", "Research", "Emails"],
    securitySchemes: {
      session: { type: "apiKey", in: "cookie", name: "better-auth.session_token", description: "The cookie set when you sign in. Over HTTPS its name starts with __Secure-." },
    },
  });
}
