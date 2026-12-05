"use client";

import { useState } from "react";
import Image from "next/image";
import { extractPayloadImages, isLargePayload, truncatedChars, payloadPreview, payloadSizeLabel } from "./collapsible-payload.helpers";

const PRE_CLASS =
  "p-3 bg-[#050505] border border-black text-[11px] font-mono overflow-auto max-h-[300px] text-[#f4d44d]";

/**
 * Renders a step's input or output. Text above the size threshold shows only a
 * short preview and its size; the full text enters the page after "Show all".
 */
export function CollapsiblePayload({ text }: { text: string }) {
  const [expanded, setExpanded] = useState(false);
  const large = isLargePayload(text);
  const cut = truncatedChars(text);
  const images = extractPayloadImages(text);
  const previews =
    images.length > 0 ? (
      <ul className="flex flex-wrap gap-2" aria-label="Images in this payload">
        {images.map((src, index) => (
          <li key={src.slice(0, 80) + index} className="border border-black/15 bg-white p-1">
            {/* Sources are arbitrary user data, so they load directly. */}
            <Image src={src} alt={`Payload image ${index + 1}`} width={320} height={160} unoptimized loading="lazy" referrerPolicy="no-referrer" className="block h-auto max-h-40 w-auto max-w-full object-contain" />
          </li>
        ))}
      </ul>
    ) : null;
  const badge =
    cut === null ? null : (
      <span
        title="The SDK cut this payload before sending it; the rest was never stored."
        className="inline-block border border-black/25 px-1.5 py-0.5 font-mono text-[9px] uppercase tracking-widest text-black/65"
      >
        Truncated by SDK · {cut.toLocaleString("en-US")} chars cut
      </span>
    );

  if (!large) {
    return badge || previews ? (
      <div className="space-y-2">
        {badge}
        <pre className={PRE_CLASS}>{text}</pre>
        {previews}
      </div>
    ) : (
      <pre className={PRE_CLASS}>{text}</pre>
    );
  }

  return (
    <div className="space-y-2">
      {badge}
      <pre className={`${PRE_CLASS} whitespace-pre-wrap break-words`}>{expanded ? text : `${payloadPreview(text)}…`}</pre>
      <div className="flex items-center justify-between gap-3">
        <span className="font-mono text-[9px] uppercase tracking-widest text-black/55">
          {expanded ? payloadSizeLabel(text) : `Preview of ${payloadSizeLabel(text)}`}
        </span>
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
          className="flex h-6 items-center gap-1 border border-black/15 px-2 font-mono text-[9px] uppercase tracking-widest text-black/55 transition-colors hover:border-black hover:text-black focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-black"
        >
          {expanded ? "Show less" : "Show all"}
        </button>
      </div>
      {previews}
    </div>
  );
}
