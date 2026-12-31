// Reads the backend's own usage from Convex and asks it to email the operator when the month's
// database traffic is running out. Reading usage runs no query, so it uses none of that traffic.
import { pathToFileURL } from "node:url";

/** Database traffic Convex includes per month on its Free and Starter plans, in GB. */
export const INCLUDED_GB = 1;
const LOWEST_LEVEL = 0.5;

export async function checkUsage({ url, key, now = new Date(), doFetch = fetch }) {
  const call = async (path, body) => {
    const response = await doFetch(`${url}${path}`, {
      method: body ? "POST" : "GET",
      headers: { Authorization: `Convex ${key}`, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
      signal: AbortSignal.timeout(30_000),
    });
    if (!response.ok) throw new Error(`${path} answered ${response.status}`);
    return response.json();
  };
  const usage = await call("/api/v1/get_current_usage");
  const usedGb = usage.metrics?.databaseIoGb?.usage?.current_month;
  if (typeof usedGb !== "number") throw new Error("Convex gave no database traffic number");
  // While Convex is still adding up earlier days, the number can be too low.
  if (usage.seedStatus !== "complete") console.log("::warning::Convex is still counting this month, so the check may be too low.");
  if (usedGb < INCLUDED_GB * LOWEST_LEVEL) return "below";
  const args = { usedGb, includedGb: INCLUDED_GB, month: now.toISOString().slice(0, 7) };
  const answer = await call("/api/action", { path: "databaseNotices:warn", args, format: "json" });
  if (answer.status !== "success") throw new Error("The warning could not be sent");
  return answer.value;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) {
  // The log is public, so it says that the check ran and nothing about the numbers.
  await checkUsage({ url: process.env.CONVEX_URL, key: process.env.CONVEX_DEPLOY_KEY });
  console.log("Backend usage checked.");
}
