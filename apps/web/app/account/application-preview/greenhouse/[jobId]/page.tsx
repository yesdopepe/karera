import { redirect } from "next/navigation";

import { postingFromPreviewLink, startApplicationHref } from "../../../applications/start-link";

/** Applications moved. Keeps older links working. */
export default async function GreenhousePreviewPage({ params }: { params: Promise<{ jobId: string }> }) {
  const { jobId } = await params;
  const posting = postingFromPreviewLink("/account/application-preview/greenhouse/" + jobId);
  redirect(posting ? startApplicationHref(posting) : "/account/applications");
}
