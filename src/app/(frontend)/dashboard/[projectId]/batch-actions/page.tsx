import Link from "next/link";
import { PageTitle } from "@/components/dashboard/page-title";
import { UncoilBatchActions } from "@/components/dashboard/uncoil-batch-actions";

export default async function BatchActionsPage({ params }: { params: Promise<{ projectId: string }> }) {
  const { projectId } = await params;
  return (
    <div className="min-h-full bg-[#0B0D10] text-[#E6E9EE]">
      <header className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[#1F242C] px-6 py-2">
        <PageTitle>Batch actions</PageTitle>
        <p className="text-[13px] text-[#8B93A1]">Do one thing to many runs at once</p>
        <Link href={`/dashboard/${projectId}/tracing`} className="ml-auto text-[13px] !text-[#8B93A1] underline underline-offset-4 hover:!text-[#E6E9EE]">Back to Tracing</Link>
      </header>
      <div className="max-w-[1040px] p-6"><UncoilBatchActions projectId={projectId} /></div>
    </div>
  );
}
