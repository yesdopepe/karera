import { redirect } from "next/navigation";

import { postingFromPreviewLink, startApplicationHref } from "../../../../applications/start-link";

/** Applications moved. Keeps older links working. */
export default async function LeverPreviewPage({ params }: { params: Promise<{ board: string; jobId: string }> }) {
  const { board, jobId } = await params;
  const posting = postingFromPreviewLink(`/account/application-preview/lever/${board}/${jobId}`);
  redirect(posting ? startApplicationHref(posting) : "/account/applications");
}
