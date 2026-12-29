import { FirstRunGate } from "@/components/dashboard/first-run-gate";
import { GroupExplorer } from "@/components/dashboard/groups/group-explorer";

export default async function UsersPage({
  params,
  searchParams,
}: {
  params: Promise<{ projectId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { projectId } = await params;
  const raw = await searchParams;
  const initialQuery = Object.fromEntries(
    Object.entries(raw).flatMap(([key, value]) => (typeof value === "string" && value ? [[key, value.slice(0, key === "q" || key === "id" ? 200 : 4096)]] : [])),
  );
  return (
    <FirstRunGate key={projectId} projectId={projectId} title="No users yet" line="Connect your agent and run it once. This page then shows who used it, what they cost and who hit errors.">
      <GroupExplorer projectId={projectId} kind="user" initialQuery={initialQuery} />
    </FirstRunGate>
  );
}
