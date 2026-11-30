import type { ReactElement, ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const replace = vi.fn();
let query = "";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ replace }),
  usePathname: () => "/dashboard/p1/alerts",
  useSearchParams: () => new URLSearchParams(query),
}));
vi.mock("./alert-history", () => ({ AlertHistory: () => null }));
vi.mock("./alerts-workspace", () => ({ AlertsWorkspace: () => null }));
vi.mock("./budgets-panel", () => ({ BudgetsPanel: () => null }));
vi.mock("./weekly-summary-panel", () => ({ WeeklySummaryPanel: () => null }));

const { AlertsSections } = await import("./alerts-sections");

type Props = { children?: ReactNode; onClick?: () => void; "aria-current"?: string };

// The component only uses mocked hooks, so it can be called directly and its element tree inspected.
function collect(node: ReactNode, found: ReactElement<Props>[] = []) {
  if (Array.isArray(node)) node.forEach((child) => collect(child, found));
  else if (node && typeof node === "object" && "props" in node) {
    found.push(node as ReactElement<Props>);
    collect((node as ReactElement<Props>).props.children, found);
  }
  return found;
}
const tree = () => collect(AlertsSections({ projectId: "p1" }));
const current = () => tree().find((el) => el.props["aria-current"] === "page")?.props.children;

describe("AlertsSections", () => {
  beforeEach(() => {
    replace.mockClear();
    query = "";
  });

  it("opens the section named in the query string and ignores unknown values", () => {
    query = "section=history";
    expect(current()).toBe("History");
    query = "section=nope";
    expect(current()).toBe("Alert rules");
  });

  it("writes the chosen section to the query string with replace", () => {
    query = "view=create";
    tree().find((el) => el.props.children === "Cost budgets")?.props.onClick?.();
    expect(replace).toHaveBeenCalledWith("/dashboard/p1/alerts?view=create&section=budgets", { scroll: false });
  });
});
