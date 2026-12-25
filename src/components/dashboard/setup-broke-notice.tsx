"use client";

import { useQuery } from "convex/react";
import { AlertTriangle } from "lucide-react";
import { api } from "../../../convex/_generated/api";
import type { Id } from "../../../convex/_generated/dataModel";

export type SetupNotice = { _id: string; kind: string; message: string };

const TITLES: Record<string, string> = {
  export_failed: "An export is failing",
  evaluator_off: "An evaluator was switched off",
  no_data: "No data is arriving",
  feedback_dropped: "Feedback was dropped",
};

export function SetupBrokeList({ notices }: { notices: SetupNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="border border-[#1F242C] bg-[#0E1115] px-3 py-2.5 shadow-[inset_3px_0_0_#F4D44D]" role="status">
      <p className="mb-1 flex items-center gap-2 font-mono text-[11px] uppercase tracking-wide text-[#E6E9EE]">
        <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden /> Your setup broke
      </p>
      <ul className="space-y-1 text-[13px] text-[#C9CED6]">
        {notices.map((notice) => (
          <li key={notice._id}>
            <span className="font-mono font-medium text-[#E6E9EE]">{TITLES[notice.kind] ?? "Setup problem"}.</span> {notice.message}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function SetupBrokeNotice({ projectId }: { projectId: string }) {
  const notices = useQuery(api.setupHealth.listOpen, { projectId: projectId as Id<"projects"> });
  return <SetupBrokeList notices={notices ?? []} />;
}
