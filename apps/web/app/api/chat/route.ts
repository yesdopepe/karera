import { chatDependencies } from "@/server/chat/dependencies";
import { createMessagePost } from "@/server/chat/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export const POST = createMessagePost(chatDependencies);
