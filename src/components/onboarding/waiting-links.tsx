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
