import { copyText } from "./clipboard.ts";

const LONE_SURROGATE = new RegExp("[\\uD800-\\uDBFF](?![\\uDC00-\\uDFFF])|(?<![\\uD800-\\uDBFF])[\\uDC00-\\uDFFF]", "g");

/** Opens the Claude app on a computer with this text typed in. The person picks the folder there and presses Enter. */
export function claudeAppLink(text: string) {
  // Half an emoji would make encodeURIComponent throw.
  return `claude://code/new?q=${encodeURIComponent(text.replace(LONE_SURROGATE, ""))}`;
}

const COPY_WAIT_MS = 300;

/**
 * Copies the text, then opens the Claude app with it typed in. Copying comes first because the app takes the focus,
 * and browsers show nothing when no app is installed. Returns whether the text was copied.
 */
export async function openInClaude(text: string, open = (href: string) => window.location.assign(href)) {
  const copied = await Promise.race([copyText(text), new Promise<boolean>((resolve) => setTimeout(resolve, COPY_WAIT_MS, false))]);
  open(claudeAppLink(text));
  return copied;
}
