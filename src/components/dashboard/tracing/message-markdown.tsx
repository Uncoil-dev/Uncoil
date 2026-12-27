import { Fragment, type ReactNode } from "react";

export type MarkdownBlock =
  | { type: "code"; text: string; lang: string }
  | { type: "list"; ordered: boolean; items: string[] }
  | { type: "paragraph"; text: string };

const BULLET = /^\s*[-*]\s+(.*)$/;
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/;

/** Splits text into fenced code, bullet or numbered lists, and paragraphs. Anything else stays plain text. */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const blocks: MarkdownBlock[] = [];
  const lines = source.replace(/\r\n?/g, "\n").split("\n");
  let paragraph: string[] = [];
  const flush = () => {
    if (paragraph.length) blocks.push({ type: "paragraph", text: paragraph.join("\n") });
    paragraph = [];
  };
  for (let i = 0; i < lines.length; i++) {
    const fence = /^\s*```\s*([\w+-]*)\s*$/.exec(lines[i]);
    if (fence) {
      flush();
      const code: string[] = [];
      for (i++; i < lines.length && !/^\s*```\s*$/.test(lines[i]); i++) code.push(lines[i]);
      blocks.push({ type: "code", text: code.join("\n"), lang: fence[1] });
      continue;
    }
    const bullet = BULLET.exec(lines[i]);
    const numbered = bullet ? null : NUMBERED.exec(lines[i]);
    const match = bullet ?? numbered;
    if (match) {
      flush();
      const ordered = Boolean(numbered);
      const last = blocks[blocks.length - 1];
      if (last?.type === "list" && last.ordered === ordered && lines[i - 1] !== "") last.items.push(match[1]);
      else blocks.push({ type: "list", ordered, items: [match[1]] });
      continue;
    }
    if (lines[i].trim() === "") flush();
    else paragraph.push(lines[i]);
  }
  flush();
  return blocks;
}

/** Inline `code` and **bold**. Everything is returned as React text nodes, so markup in the source is never interpreted. */
function inline(text: string): ReactNode {
  return text.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, index) => {
    if (part.length > 2 && part.startsWith("`") && part.endsWith("`")) return <code key={index} className="rounded bg-[#1B2028] px-1 font-mono text-[0.85em]">{part.slice(1, -1)}</code>;
    if (part.length > 4 && part.startsWith("**") && part.endsWith("**")) return <strong key={index} className="font-semibold">{part.slice(2, -2)}</strong>;
    return <Fragment key={index}>{part}</Fragment>;
  });
}

export function MessageMarkdown({ text }: { text: string }) {
  return (
    <div data-reading className="flex flex-col gap-2 text-sm leading-6">
      {parseMarkdown(text).map((block, index) => {
        if (block.type === "code") return <pre key={index} className="max-h-80 overflow-auto rounded-md border border-[#1F242C] bg-[#0D1014] p-2 font-mono text-xs leading-5 text-[#C9CED6]"><code>{block.text}</code></pre>;
        if (block.type === "list") {
          const Tag = block.ordered ? "ol" : "ul";
          return <Tag key={index} className={`${block.ordered ? "list-decimal" : "list-disc"} pl-5`}>{block.items.map((item, n) => <li key={n}>{inline(item)}</li>)}</Tag>;
        }
        return <p key={index} className="whitespace-pre-wrap">{inline(block.text)}</p>;
      })}
    </div>
  );
}
