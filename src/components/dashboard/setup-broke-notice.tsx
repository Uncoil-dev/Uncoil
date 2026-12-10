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
};

export function SetupBrokeList({ notices }: { notices: SetupNotice[] }) {
  if (notices.length === 0) return null;
  return (
    <div className="border border-[#090909] bg-[#fff4b5] p-4" role="status">
      <p className="mb-2 flex items-center gap-2 font-mono text-xs uppercase tracking-wide text-[#090909]">
        <AlertTriangle className="h-4 w-4 shrink-0" /> Your setup broke
      </p>
      <ul className="space-y-1 text-sm text-[#090909]">
        {notices.map((notice) => (
          <li key={notice._id}>
            <span className="font-mono font-medium">{TITLES[notice.kind] ?? "Setup problem"}.</span> {notice.message}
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
