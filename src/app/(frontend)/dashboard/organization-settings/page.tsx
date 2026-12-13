import { DashboardTopbar } from "@/components/dashboard/dashboard-topbar";
import { OrganizationSettings } from "@/components/dashboard/organization-settings";

export default function OrganizationSettingsPage() {
  return <div className="flex flex-col gap-6"><DashboardTopbar title="Workspace settings" description="Name, projects, members and sign-in for this workspace." /><div className="px-6 pb-20"><OrganizationSettings /></div></div>;
}
