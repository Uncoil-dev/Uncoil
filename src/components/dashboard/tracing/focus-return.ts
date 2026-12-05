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
