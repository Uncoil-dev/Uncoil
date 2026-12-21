/** Moves focus to the trace list (id trace-rows, tabIndex -1) and scrolls it into view. */
export function focusTraceRows(doc: Document = document) {
  const box = doc.getElementById("trace-rows");
  if (!box) return false;
  box.scrollIntoView?.({ block: "start" });
  box.focus({ preventScroll: true });
  return true;
}

/** Skip link target: the first trace row when there is one (so the next Tab moves on to the second row), otherwise the list container. */
export function focusFirstTrace(doc: Document = document) {
  const row = doc.querySelector<HTMLElement>("tr[data-run-id]");
  if (!row) return focusTraceRows(doc);
  row.scrollIntoView?.({ block: "nearest" });
  row.focus();
  return true;
}

/** First focusable element of the Tracing page: hidden until focused, then a 40px yellow bar. */
export function SkipToTraces() {
  return (
    <a
      href="#trace-rows"
      onClick={(event) => { event.preventDefault(); focusFirstTrace(); }}
      className="sr-only focus:not-sr-only focus:fixed focus:left-2 focus:top-2 focus:z-50 focus:flex focus:h-10 focus:items-center focus:border-2 focus:border-[#090909] focus:bg-[#F4D44D] focus:px-4 focus:text-sm focus:font-medium focus:text-[#090909] focus:outline-2 focus:outline-offset-2 focus:outline-[#eceae3]"
    >
      Skip to traces
    </a>
  );
}
