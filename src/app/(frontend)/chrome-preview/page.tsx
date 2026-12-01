import Link from "next/link";
import { ErrorScene, errorButton, errorGhost } from "@/components/marketing/chrome/error-scene";

export default async function Preview({ searchParams }: { searchParams: Promise<{ code?: string; tone?: string }> }) {
  const q = await searchParams;
  const code = q.code === "500" ? "500" : "404";
  const tone = q.tone === "morning" ? "morning" : "night";
  return code === "404" ? (
    <ErrorScene
      code="404"
      tone={tone}
      failedAt={1}
      reason="page not found"
      title="This run stops here."
      body="The page you asked for moved, never existed, or belongs to a project you can't open. Everything else is still where you left it."
      actions={
        <>
          <Link href="/" className={errorButton}>Back home</Link>
          <Link href="/docs" className={errorGhost}>Read the docs</Link>
        </>
      }
    />
  ) : (
    <ErrorScene
      code="500"
      tone={tone}
      failedAt={3}
      reason="server error"
      title="Something broke on our side."
      body="We logged it with everything we need, so there is nothing for you to send. Try again in a moment."
      detail={<p className="font-mono text-[11px] uppercase tracking-[0.14em] opacity-50">ref 3f9a21c7 · eu-north</p>}
      actions={
        <>
          <Link href="#" className={errorButton}>Try again</Link>
          <Link href="/" className={errorGhost}>Back home</Link>
          <Link href="/status" className={errorGhost}>Status</Link>
        </>
      }
    />
  );
}
