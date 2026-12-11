import { ProjectHome } from "@/components/dashboard/project-home/project-home";

export function ProjectDashboardContent({ projectId }: { projectId: string }) {
  return <ProjectHome projectId={projectId} />;
}
