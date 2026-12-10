import { renderToStaticMarkup } from "react-dom/server";
import { expect, test } from "vitest";
import { SetupBrokeList } from "./setup-broke-notice";

test("shows nothing when nothing is broken", () => {
  expect(renderToStaticMarkup(<SetupBrokeList notices={[]} />)).toBe("");
});

test("lists each problem with its plain-language title", () => {
  const html = renderToStaticMarkup(
    <SetupBrokeList notices={[{ _id: "1", kind: "export_failed", message: 'Sending to "Slack" is failing.' }, { _id: "2", kind: "no_data", message: "No runs for 30 hours." }]} />,
  );
  expect(html).toContain("Your setup broke");
  expect(html).toContain("An export is failing.");
  expect(html).toContain("No data is arriving.");
});
