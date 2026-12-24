import { Actions } from "@/app/ui";

import { withdrawCvFacts } from "./actions";
import { CvReview } from "./cv-review";
import type { ApprovedCvFacts } from "./facts";
import { RemoveFacts } from "./remove-facts";

export function WorkFactsReview({ approved }: { approved: ApprovedCvFacts | null }) {
  return <div className="grid gap-6" data-slot="work-facts">
    <CvReview key={approved?.approvedAt ?? "empty"} saved={approved?.facts ?? null} />
    {approved && <form action={withdrawCvFacts}><Actions><RemoveFacts /></Actions></form>}
  </div>;
}
