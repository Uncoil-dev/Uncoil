import { PageScene } from "@/components/dashboard/page-scenes";

const PAGE_FONT = "font-[family-name:var(--font-geist-pixel-square)]";

/** The detail pane before a session is picked: dark like the rest of the page, pinned to the viewport so the message stays visible beside a long list. */
export function SessionEmptyDetail() {
  return (
    <div className="hidden bg-[#090909] p-10 text-[#eceae3] lg:sticky lg:top-0 lg:grid lg:h-svh lg:place-items-center">
      <div className="flex max-w-xs flex-col items-center text-center">
        <PageScene kind="sessions" height={120} className="mb-8" />
        <p className={`${PAGE_FONT} text-2xl`}>Pick a session</p>
        <p className="mt-2 leading-5 text-[#a9a693]">Pick a session to see its runs. The whole conversation opens here as a transcript, question by answer, in order. Use ↑ and ↓ to move between sessions.</p>
      </div>
    </div>
  );
}
