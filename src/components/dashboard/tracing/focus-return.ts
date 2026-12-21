type Focusable = { focus: () => void };

/**
 * After a popover closes, keyboard focus would otherwise fall back to the page body. Put it back on
 * the control that opened the popover, unless the person already moved focus somewhere else.
 */
export function returnFocus(trigger: Focusable | null, active: unknown, body: unknown) {
  if (!trigger) return false;
  if (active && active !== body) return false;
  trigger.focus();
  return true;
}

/** After a trace closes, focus goes back to its row (marked data-run-id) unless focus already moved elsewhere. */
export function returnFocusToRow(doc: Document, runId: string | null) {
  if (!runId) return false;
  const row = Array.from(doc.querySelectorAll<HTMLElement>("tr[data-run-id]")).find((item) => item.dataset.runId === runId) ?? null;
  return returnFocus(row, doc.activeElement, doc.body);
}
