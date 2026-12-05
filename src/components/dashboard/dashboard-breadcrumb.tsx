import Link from "next/link";
import { ChevronRight } from "lucide-react";

const linkClass =
  "text-black outline-none transition-colors hover:text-black/70 focus-visible:ring-2 focus-visible:ring-black focus-visible:ring-offset-2 focus-visible:ring-offset-[#f3f2ed]";

/** Breadcrumb trail for the topbar: a labelled landmark, with the current page marked for screen readers. */
export function DashboardBreadcrumb({ segments, dashboardHref, sectionHref }: { segments: string[]; dashboardHref: string; sectionHref: string }) {
  const depth = segments.length;
  return (
    <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-2 text-[11px] uppercase tracking-wider text-black/55">
      <ol className="flex min-w-0 items-center gap-2 overflow-hidden">
        <li className="shrink-0">
          <Link href={dashboardHref} aria-current={depth <= 2 ? "page" : undefined} className={linkClass}>
            Dashboard
          </Link>
        </li>
        {depth > 2 ? (
          <li className="flex min-w-0 items-center gap-2">
            <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
            {depth > 3 ? (
              <Link href={sectionHref} className={`truncate ${linkClass}`}>{segments[2]}</Link>
            ) : (
              <span aria-current="page" className="truncate text-black">{segments[2]}</span>
            )}
          </li>
        ) : null}
        {depth > 3 ? (
          <li className="flex min-w-0 items-center gap-2">
            <ChevronRight className="size-3 shrink-0" aria-hidden="true" />
            <span aria-current="page" className="truncate text-black/60">{segments[3]}</span>
          </li>
        ) : null}
      </ol>
    </nav>
  );
}
