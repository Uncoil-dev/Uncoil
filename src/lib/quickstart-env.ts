import { ownOrigin } from "./regions.ts";

/** Trims a value and returns an empty string when it holds a quote, backtick or line break that would break the shell line. */
function safeValue(value: string): string {
  const trimmed = value.trim();
  return /["'`\r\n]/.test(trimmed) ? "" : trimmed;
}

/**
 * The key and region (and the address, on a self-hosted copy) as a .env file and as PowerShell commands for the current session. With the project's id the SDKs
 * can print a link to each run in the terminal; a key alone does not name its project.
 */
export function keyEnvLines(key: string, region: string, projectId = ""): { dotenv: string; powershell: string } {
  const values = [["UNCOIL_API_KEY", safeValue(key)], ["UNCOIL_REGION", safeValue(region)]];
  const host = ownOrigin();
  if (host) values.push(["UNCOIL_HOST", host]);
  if (safeValue(projectId)) values.push(["UNCOIL_PROJECT_ID", safeValue(projectId)]);
  return {
    dotenv: values.map(([name, value]) => `${name}=${value}`).join("\n"),
    powershell: values.map(([name, value]) => `$env:${name}="${value}"`).join("\n"),
  };
}
