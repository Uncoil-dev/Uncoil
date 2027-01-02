import { copyText } from "./clipboard.ts";

export const LONE_SURROGATE = new RegExp("[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]", "g");

/**
 * Coding tools a link can open on a computer with a text typed in. In each of them the person presses Enter.
 * A tool that a link can't do this for doesn't belong here, and neither does a web chat: it can't see the code, and the
 * text would sit in a web address.
 */
export const TOOLS = [
  { id: "claude", name: "Claude", link: "claude://code/new?q=" },
  { id: "codex", name: "Codex", link: "codex://new?prompt=" },
  // Grok Build kept the link of its old name, Cursor. It refuses a longer one.
  { id: "grok-build", name: "Grok Build", note: "was Cursor", link: "cursor://anysphere.cursor-deeplink/prompt?text=", maxLink: 10_000 },
  { id: "antigravity", name: "Antigravity", note: "Gemini", link: "antigravity://open?prompt=" },
  { id: "vscode", name: "VS Code", link: "vscode://agents/new?prompt=" },
] as const satisfies ReadonlyArray<{ id: string; name: string; note?: string; link: string; maxLink?: number }>;

export type Tool = (typeof TOOLS)[number];
export type ToolId = Tool["id"];

export const findTool = (id: string | null) => TOOLS.find((tool) => tool.id === id);

/** What a tool opens with when the whole text doesn't fit in its link. */
const PASTE_HERE = "A run of my agent failed. The details are below:\n\n";

/** The link that opens a tool with this text typed in. `cut` is true when the text didn't fit and has to be pasted there. */
export function toolLink(tool: Tool, text: string) {
  // Half an emoji would make encodeURIComponent throw.
  const href = tool.link + encodeURIComponent(text.replace(LONE_SURROGATE, ""));
  return "maxLink" in tool && href.length > tool.maxLink ? { href: tool.link + encodeURIComponent(PASTE_HERE), cut: true } : { href, cut: false };
}

const COPY_WAIT_MS = 300;

/**
 * Copies the text, or the longer `toCopy` that no link has room for, then opens the tool with it typed in. Copying comes first because the app takes the focus,
 * and browsers show nothing when no app is installed.
 */
export async function openInTool(tool: Tool, text: string, open = (href: string) => window.location.assign(href), toCopy = text) {
  const copied = await Promise.race([copyText(toCopy), new Promise<boolean>((resolve) => setTimeout(resolve, COPY_WAIT_MS, false))]);
  const { href, cut } = toolLink(tool, text);
  open(href);
  return { copied, cut };
}
