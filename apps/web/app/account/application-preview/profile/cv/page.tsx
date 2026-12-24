import { redirect } from "next/navigation";

/** These settings moved. Keeps older links working. */
export default function CvFactsPage() {
  redirect("/account/settings/profile#work-facts");
}
