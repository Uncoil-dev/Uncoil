import { redirect } from "next/navigation";

/** Workspaces are picked from the sidebar menu now; the old page sends people to the project list of the active workspace. */
export default function OrganizationsPage() {
  redirect("/dashboard/projects");
}
