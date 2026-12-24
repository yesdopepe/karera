import { Skeleton } from "@/app/ui";

export default function Loading() {
  return <div data-slot="chat-loading" className="mx-auto w-full max-w-180 px-4 pt-4"><Skeleton lines={5} label="Loading chat…" /></div>;
}
