import type { ReactNode } from "react";

export const MAIN_CONTENT_ID = "main-content";

/** First tab stop: hidden until focused, then jumps past the navigation to the page content. */
export function SkipLink() {
  return (
    <a
      href={`#${MAIN_CONTENT_ID}`}
      className="fixed left-3 top-3 z-[100] -translate-y-[200%] border-2 border-[#090909] bg-[#f4d44d] px-4 py-2 font-mono text-xs uppercase tracking-[0.12em] text-[#090909] focus:translate-y-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#090909]"
    >
      Skip to content
    </a>
  );
}

/** The single main landmark for public pages; pages render their own content in plain containers. */
export function MainLandmark({ children }: { children: ReactNode }) {
  return (
    <main id={MAIN_CONTENT_ID} tabIndex={-1} className="outline-none">
      {children}
    </main>
  );
}
