import { chatDependencies } from "@/server/chat/dependencies";
import { createButtonPost } from "@/server/chat/http";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 300;

export const POST = createButtonPost(chatDependencies);
