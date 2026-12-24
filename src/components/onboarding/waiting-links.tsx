import Link from "next/link";
import { getDeploymentRegion, getUncoilRegion } from "@/lib/regions";

/** A support mailto whose subject and body carry the project id and region, so support can look it up at once. */
export function supportMailto(projectId: string, regionName: string): string {
  const subject = "Uncoil setup help: no traces yet";
  const body = `Project ID: ${projectId || "unknown"}\nRegion: ${regionName}\n\nI have not seen my first trace yet. What I tried:\n`;
  return `mailto:support@uncoil.dev?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
}

/** Links under the listening card: a sample trace, the troubleshooting guide, a way to skip, and support once someone is stuck. */
export function WaitingLinks({ elapsed, projectId }: { elapsed: number; projectId: string }) {
  const region = getUncoilRegion(getDeploymentRegion());
  return (
    <div className="mt-4 flex flex-wrap items-center gap-x-6 gap-y-3">
      {elapsed >= 30 ? (
        // A new tab keeps this page listening, so the first run is not missed.
        <Link href="/demo" target="_blank" rel="noopener noreferrer" className="text-sm text-[#B8BEC9] underline underline-offset-4 transition-colors hover:text-[#E6E9EE]">Explore a sample trace while you wait</Link>
      ) : null}
      <Link href={projectId ? `/dashboard/${projectId}/tracing` : "/dashboard"} className="font-mono text-[11px] uppercase tracking-[0.12em] text-[#B8BEC9] underline underline-offset-4 hover:text-[#E6E9EE]">Skip for now, I&apos;ll connect later</Link>
      {elapsed >= 60 ? (
        <Link href="/docs/troubleshooting" target="_blank" rel="noopener noreferrer" className="text-sm text-[#B8BEC9] underline underline-offset-4 transition-colors hover:text-[#E6E9EE]">Read the troubleshooting guide</Link>
      ) : null}
      {elapsed >= 120 ? (
        <a href={supportMailto(projectId, region.shortName)} className="text-sm text-[#B8BEC9] underline underline-offset-4 transition-colors hover:text-[#E6E9EE]">Still stuck? Email support</a>
      ) : null}
    </div>
  );
}

/** Seconds of silence before the checklist of usual causes appears. */
export const CHECKLIST_AFTER_SECONDS = 30;

export const WAITING_CHECKLIST: { title: string; detail: string; href: string }[] = [
  { title: "Wrong or missing key", detail: "Set UNCOIL_API_KEY where the agent actually runs, not just in your shell.", href: "/docs/troubleshooting#the-run-never-appears" },
  { title: "Wrong region", detail: "A key only works in the region it was made in. Set UNCOIL_REGION to match.", href: "/docs/data-regions" },
  { title: "Script ended before sending", detail: "A script that crashes or ends quickly, or a serverless handler, can stop before its run is sent. Call flush() last, in a finally block.", href: "/docs/troubleshooting#the-run-never-appears" },
  { title: "Firewall or proxy", detail: "The process must be able to reach Uncoil over HTTPS. Check its logs for an Uncoil Warning line.", href: "/docs/troubleshooting#sdk-warning-codes" },
];

/** After half a minute of silence, lists the four usual reasons a first trace does not arrive. */
export function WaitingChecklist({ elapsed }: { elapsed: number }) {
  if (elapsed < CHECKLIST_AFTER_SECONDS) return null;
  return (
    <section aria-label="Common reasons no trace has arrived" className="mt-4 border border-[#1F242C] bg-[#0E1115] p-4">
      <p className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#B8BEC9]">Nothing yet? Check these</p>
      <ul className="mt-3 grid gap-3">
        {WAITING_CHECKLIST.map((item) => (
          <li key={item.title} className="text-sm leading-5 text-[#8B93A1]">
            <Link href={item.href} target="_blank" rel="noopener noreferrer" className="text-[#E6E9EE] underline underline-offset-4">{item.title}</Link>
            {". "}{item.detail}
          </li>
        ))}
      </ul>
    </section>
  );
}
