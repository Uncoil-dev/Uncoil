import { copyText } from "@/lib/clipboard";

export const COPY_FAILED_LABEL = "Copy failed, select the text and copy it by hand";

/** Copies the text and returns the label to show: the success label only when the clipboard accepted it. */
export async function copyFeedbackLabel(text: string, successLabel: string) {
  return (await copyText(text)) ? successLabel : COPY_FAILED_LABEL;
}
