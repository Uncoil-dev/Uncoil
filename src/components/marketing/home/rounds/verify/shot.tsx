import Image from "next/image";
import { LABEL } from "../../ui";

/** A real product screen in a plain black frame. `lit` gives it the section's one yellow shadow. */
export function Shot({ src, w, h, alt, title, lit, sizes = "(min-width: 1280px) 720px, 100vw" }: { src: string; w: number; h: number; alt: string; title: string; lit?: boolean; sizes?: string }) {
  return (
    <figure className={`border-2 border-[#090909] bg-[#090909] text-[#eceae3] ${lit ? "shadow-[10px_10px_0_0_#f4d44d,10px_10px_0_2px_#090909]" : "shadow-[10px_10px_0_0_#090909]"}`}>
      <p className={`flex items-center gap-3 border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}>
        <span aria-hidden="true" className="flex gap-1"><i className="size-2 bg-[#eceae3]/30" /><i className="size-2 bg-[#eceae3]/30" /><i className="size-2 bg-[#eceae3]/30" /></span>
        <span>{title}</span>
        <span className="ml-auto text-[#eceae3]/60">Example data</span>
      </p>
      <Image src={src} alt={alt} width={w} height={h} sizes={sizes} className="block h-auto w-full" />
    </figure>
  );
}

/** The copied fix prompt, as it lands in a coding agent's chat box. */
export function PromptCard({ text, lit, className = "" }: { text: string; lit?: boolean; className?: string }) {
  return (
    <div className={`border-2 border-[#090909] bg-[#090909] text-[#eceae3] ${lit ? "shadow-[10px_10px_0_0_#f4d44d,10px_10px_0_2px_#090909]" : "shadow-[10px_10px_0_0_#090909]"} ${className}`}>
      <p className={`flex items-center justify-between border-b border-[#eceae3]/20 px-4 py-3 ${LABEL}`}><span>Copy fix prompt · on run_dd4a324f4c8d</span><span className="text-[#eceae3]/60">Copied</span></p>
      <pre className="whitespace-pre-wrap break-words px-4 py-4 font-mono text-[12px] leading-[1.65] text-[#eceae3]/85">{text}</pre>
    </div>
  );
}
