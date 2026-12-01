import Link from "next/link";
import { ErrorScene, errorButton, errorGhost } from "@/components/marketing/chrome/error-scene";
import { ErrorSand, ErrorScan, ErrorTraceView, ErrorWaterfall, type ErrorProps } from "@/components/marketing/chrome/error-variants";
import { noIndex } from "@/lib/seo";

export const metadata = { title: "Error page preview", ...noIndex };

function FirstOption(p: ErrorProps) {
  return <ErrorScene {...p} failedAt={p.code === "404" ? 1 : 3} />;
}
const OPTIONS = [FirstOption, ErrorWaterfall, ErrorSand, ErrorTraceView, ErrorScan];

export default async function Preview({ searchParams }: { searchParams: Promise<{ code?: string; error?: string }> }) {
  const q = await searchParams;
  const Option = OPTIONS[(Number(q.error) || 1) - 1] ?? FirstOption;
  return q.code === "500" ? (
    <Option
      code="500"
      reason="server error"
      title="Something broke on our side."
      body="We logged it with everything we need, so there is nothing for you to send. Try again in a moment."
      detail={<p className="font-mono text-[11px] uppercase tracking-[0.14em] opacity-50">ref 3f9a21c7 · eu-north</p>}
      actions={
        <>
          <Link href="#" className={errorButton}>Try again</Link>
          <Link href="/" className={errorGhost}>Back home</Link>
        </>
      }
    />
  ) : (
    <Option
      code="404"
      reason="page not found"
      title="This run stops here."
      body="The page you asked for moved, never existed, or belongs to a project you can't open. Everything else is where you left it."
      actions={
        <>
          <Link href="/" className={errorButton}>Back home</Link>
          <Link href="/docs" className={errorGhost}>Read the docs</Link>
        </>
      }
    />
  );
}
