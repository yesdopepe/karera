import { redirect } from "next/navigation";

/** Applications moved. Keeps older links working. */
export default function ApplicationPreviewPage() {
  redirect("/account/applications");
}
