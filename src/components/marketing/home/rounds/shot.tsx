import Image from "next/image";

type Box = { x: number; y: number; w: number; h: number };

/**
 * A real product screenshot cut to one part of it. `crop` and `mark` are in the picture's own
 * pixels; the cut keeps its shape at any width, and `mark` draws a yellow frame around the part
 * the text is talking about. The original file is served as is: a cut shows a small part of it
 * at a large size, so a resized copy would blur.
 */
export function Shot({ src, w, h, crop, mark, alt, className = "" }: { src: string; w: number; h: number; crop: Box; mark?: Box; alt: string; className?: string }) {
  const pct = (v: number, of: number) => `${(v / of) * 100}%`;
  return (
    <div className={`relative overflow-hidden bg-[#0b0d10] ${className}`} style={{ aspectRatio: `${crop.w} / ${crop.h}` }}>
      <Image
        src={src}
        alt={alt}
        width={w}
        height={h}
        unoptimized
        className="absolute max-w-none"
        style={{ width: pct(w, crop.w), left: pct(-crop.x, crop.w), top: pct(-crop.y, crop.h) }}
      />
      {mark && (
        <span
          aria-hidden="true"
          className="absolute border-[3px] border-[#f4d44d]"
          style={{ left: pct(mark.x - crop.x, crop.w), top: pct(mark.y - crop.y, crop.h), width: pct(mark.w, crop.w), height: pct(mark.h, crop.h) }}
        />
      )}
    </div>
  );
}
