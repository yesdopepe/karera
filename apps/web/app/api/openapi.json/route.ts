import { openApiDocument } from "@/server/api/document";
import { getAuthRuntimeConfig } from "@/server/auth/config";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return Response.json(openApiDocument(getAuthRuntimeConfig().baseURL), { headers: { "Cache-Control": "public, max-age=300" } });
}
