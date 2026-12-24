import { redirect } from "next/navigation";

/** These settings moved. Keeps older links working. */
export default function ApplicationProfilePage() {
  redirect("/account/settings/profile");
}
