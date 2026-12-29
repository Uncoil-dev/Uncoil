import Link from "next/link";
import { PageTitle } from "@/components/dashboard/page-title";
import { UncoilScoreConfigs } from "@/components/dashboard/uncoil-score-configs";

export default async function ScoreTypesPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <div className="min-h-full bg-[#0B0D10] text-[#E6E9EE]">
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#1F242C] px-6 py-2">
        <PageTitle>Score types</PageTitle>
        <p className="text-[13px] text-[#8B93A1]">What your agent can be graded on</p>
        <Link href={`/dashboard/${projectId}/scores`} className="ml-auto text-[13px] !text-[#8B93A1] underline underline-offset-4 hover:!text-[#E6E9EE]">Back to Scores</Link>
      </header>
      <div className="max-w-[1040px] p-6"><UncoilScoreConfigs projectId={projectId} /></div>
    </div>
  );
}
