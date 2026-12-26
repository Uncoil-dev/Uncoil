import { isValidElement, type ReactElement, type ReactNode } from "react";
import { describe, expect, it, vi } from "vitest";

// Hold hook state outside React so the component can be driven without a DOM.
const slots: unknown[] = [];
let cursor = 0;
vi.mock("react", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react")>();
  return {
    ...actual,
    useState: (initial: unknown) => {
      const i = cursor++;
      if (!(i in slots)) slots[i] = initial;
      return [slots[i], (v: unknown) => void (slots[i] = v)];
    },
  };
});

import { FirstTraceSnippet } from "./first-trace-snippet";

function render() {
  cursor = 0;
  return FirstTraceSnippet() as ReactElement;
}

function find(node: ReactNode, test: (el: ReactElement<Record<string, unknown>>) => boolean): ReactElement<Record<string, unknown>> | null {
  if (Array.isArray(node)) {
    for (const child of node) {
      const hit = find(child, test);
      if (hit) return hit;
    }
    return null;
  }
  if (!isValidElement<Record<string, unknown>>(node)) return null;
  return test(node) ? node : find(node.props.children as ReactNode, test);
}

function text(node: ReactNode): string {
  if (Array.isArray(node)) return node.map(text).join("");
  if (isValidElement<{ children?: ReactNode }>(node)) return text(node.props.children);
  return typeof node === "string" ? node : "";
}

describe("FirstTraceSnippet", () => {
  it("shows the Python snippet first and switches to the TypeScript init snippet", () => {
    const code = (tree: ReactElement) => text(find(tree, (el) => el.type === "code"));
    expect(code(render())).toContain("uncoil.init()");

    const tsButton = find(render(), (el) => el.type === "button" && text(el as ReactNode) === "TypeScript");
    (tsButton!.props.onClick as () => void)();

    const after = code(render());
    expect(after).toContain('import { init, observe, traceAgent } from "@uncoil.dev/sdk"');
    expect(after).toContain("await tracing.ready;");
    expect(after).not.toContain("import uncoil");
  });
});
