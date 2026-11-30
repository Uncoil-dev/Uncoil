import { describe, expect, it } from "vitest";

import { keyEnvLines } from "./quickstart-env";

describe("keyEnvLines", () => {
  it("writes the key and region as .env lines", () => {
    expect(keyEnvLines("uncoil_sk_live_eu_abc", "eu").dotenv).toBe("UNCOIL_API_KEY=uncoil_sk_live_eu_abc\nUNCOIL_REGION=eu");
  });

  it("writes the same values as PowerShell environment variables", () => {
    expect(keyEnvLines("uncoil_sk_live_us_abc", "us").powershell).toBe('$env:UNCOIL_API_KEY="uncoil_sk_live_us_abc"\n$env:UNCOIL_REGION="us"');
  });

  it("trims whitespace and drops values with quotes or line breaks", () => {
    expect(keyEnvLines("  uncoil_sk_live_eu_abc \n".trimEnd(), "eu").dotenv).toBe("UNCOIL_API_KEY=uncoil_sk_live_eu_abc\nUNCOIL_REGION=eu");
    const bad = keyEnvLines('abc"; rm -rf ~', "eu\nX=1");
    expect(bad.dotenv).toBe("UNCOIL_API_KEY=\nUNCOIL_REGION=");
    expect(bad.powershell).toBe('$env:UNCOIL_API_KEY=""\n$env:UNCOIL_REGION=""');
  });
});
