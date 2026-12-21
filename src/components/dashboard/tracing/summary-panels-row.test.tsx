import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { PathsPanel, panelOpenFromStorage } from "./paths-panel";
import { VersionsPanel } from "./versions-panel";
import { ErrorGroupsPanel } from "./error-groups";
import { FacetGroup } from "./facet-filter";

const noop = () => undefined;

function closedPanels() {
  return renderToStaticMarkup(
    <div>
      <ErrorGroupsPanel data={undefined} open={false} loading={false} clock={0} onToggle={noop} onSelect={noop} />
      <PathsPanel projectId="p1" params={new URLSearchParams()} open={false} onToggle={noop} onSelect={noop} />
      <VersionsPanel projectId="p1" params={new URLSearchParams()} open={false} clock={0} onToggle={noop} onSelect={noop} />
    </div>,
  );
}

describe("collapsed summary panels", () => {
  it("renders three toggle buttons, each closed and named", () => {
    const html = closedPanels();
    const buttons = html.match(/<button[^>]*aria-expanded="false"[^>]*>/g) ?? [];
    expect(buttons).toHaveLength(3);
    for (const name of ["Error groups", "Common paths", "Prompt versions"]) expect(html).toContain(`aria-label="${name}"`);
    expect(html).not.toContain("Loading");
  });

  it("opens only on a stored open choice", () => {
    expect(panelOpenFromStorage(null)).toBe(false);
    expect(panelOpenFromStorage("closed")).toBe(false);
    expect(panelOpenFromStorage("open")).toBe(true);
  });

  it("marks an open panel as expanded", () => {
    const html = renderToStaticMarkup(<PathsPanel projectId="p1" params={new URLSearchParams()} open onToggle={noop} onSelect={noop} />);
    expect(html).toContain('aria-expanded="true"');
  });
});

describe("filter facet while counts load", () => {
  it("reserves room for the values before they arrive", () => {
    const html = renderToStaticMarkup(<FacetGroup label="Step type" values={[]} counts={undefined} defaultOpen onChange={noop} />);
    expect(html).toContain("min-h-28");
  });
});