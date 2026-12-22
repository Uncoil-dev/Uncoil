import { ownOrigin } from "./regions.ts";

/** Trims a value and returns an empty string when it holds a quote, backtick or line break that would break the shell line. */
function safeValue(value: string): string {
  const trimmed = value.trim();
  return /["'`\r\n]/.test(trimmed) ? "" : trimmed;
}

/** The key and region (and the address, on a self-hosted copy) as a .env file and as PowerShell commands for the current session. */
export function keyEnvLines(key: string, region: string): { dotenv: string; powershell: string } {
  const safeKey = safeValue(key);
  const safeRegion = safeValue(region);
  const host = ownOrigin();
  return {
    dotenv: `UNCOIL_API_KEY=${safeKey}\nUNCOIL_REGION=${safeRegion}${host ? `\nUNCOIL_HOST=${host}` : ""}`,
    powershell: `$env:UNCOIL_API_KEY="${safeKey}"\n$env:UNCOIL_REGION="${safeRegion}"${host ? `\n$env:UNCOIL_HOST="${host}"` : ""}`,
  };
}
