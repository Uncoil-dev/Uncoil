import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";

import { PlugBoardScene, RegionTowerScene, SteppingStonesScene, VaultScene } from "./scenes";

const render = (C: () => React.ReactElement) => renderToStaticMarkup(createElement(C));

describe("reference page scenes", () => {
  it("labels every part of each scene", () => {
    const vault = render(VaultScene);
    for (const l of ["Isolation", "EU region", "Key hashing", "Encryption"]) expect(vault).toContain(l);
    const towers = render(RegionTowerScene);
    for (const l of ["Region checks", "Lauterbourg, France", "Ingestion", "Alerts + policies"]) expect(towers).toContain(l);
    const plugs = render(PlugBoardScene);
    for (const l of ["OpenTelemetry (OTLP)", "LangChain", "Slack", "CrewAI"]) expect(plugs).toContain(l);
    const stones = render(SteppingStonesScene);
    for (const l of ["Shipped", "In progress", "Planned", "OpenTelemetry ingestion", "CI regression checks"]) expect(stones).toContain(l);
  });

  it("claims no live status in the region scene", () => {
    expect(render(RegionTowerScene).toLowerCase()).not.toMatch(/operational|all systems|green/);
  });
});
