import Link from "next/link";
import { cn, formatAlertType, formatRelativeTime } from "@/lib/utils";
import { historyLink } from "./alert-history-view";

type BellAlert = { runId: string; ruleId?: string; type: string; triggeredAt: string; message: string; readAt?: string | number };

/** One alert in the top bar bell menu. It links where the alert history does: the trace, or Tracing over the alert's window. */
export function AlertBellItem({ projectId, alert, onOpen }: { projectId: string; alert: BellAlert; onOpen: () => void }) {
  const isUnread = !alert.readAt;
  return (
    <Link
      href={historyLink(projectId, alert).href}
      onClick={onOpen}
      className={cn(
        "relative block border p-3 transition-colors hover:border-black/30",
        isUnread
          ? "border-black/30 bg-[#f3f2ed] hover:bg-[#e4e1d8]"
          : "border-black/15 bg-[#f3f2ed] hover:bg-white",
      )}
    >
      {isUnread ? <span className="absolute left-0 top-0 h-full w-1 bg-black" /> : null}
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          {isUnread ? (
            <span className="shrink-0 bg-black px-1.5 py-0.5 font-mono text-[8px] font-bold uppercase tracking-wider text-white">
              New
            </span>
          ) : null}
          <span
            className={cn(
              "truncate font-mono text-[10px] uppercase tracking-widest",
              alert.type === "cost_exceeded" ? "text-[#7d5e00]" : "text-red-600",
            )}
          >
            {formatAlertType(alert.type)}
          </span>
        </div>
        <span className="shrink-0 font-mono text-[9px] text-black/55">
          {formatRelativeTime(alert.triggeredAt)}
        </span>
      </div>
      <p
        className={cn(
          "mt-2 line-clamp-2 font-sans text-xs leading-relaxed",
          isUnread ? "text-black" : "text-black/70",
        )}
      >
        {alert.message}
      </p>
    </Link>
  );
}
