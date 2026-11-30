"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.fetchTopics = fetchTopics;
exports.formatTopics = formatTopics;
const index_1 = require("./index");
/** Reads the project's current topics with its API key. Throws an Error with a plain message on failure. */
async function fetchTopics(options = {}) {
    const apiKey = (options.apiKey || process.env.UNCOIL_API_KEY || "").trim();
    if (!apiKey)
        throw new Error("No API key was found. Set UNCOIL_API_KEY, run `npx @uncoil.dev/sdk login`, or pass --key.");
    const region = options.region ?? (/^uncoil_sk_live_us_/.test(apiKey) ? "us" : "eu");
    const host = (options.host || process.env.UNCOIL_HOST || index_1.UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "");
    let response;
    try {
        response = await fetch(`${host}/api/sdk/topics`, { headers: { Authorization: `Bearer ${apiKey}` }, signal: AbortSignal.timeout(options.timeoutMs ?? 15000) });
    }
    catch (error) {
        const timedOut = error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError");
        throw new Error(timedOut ? `Topics request to ${host} timed out. Check your connection and try again.` : `Could not reach ${host}. Check your connection, region and UNCOIL_HOST.`);
    }
    if (!response.ok) {
        const body = (await response.json().catch(() => ({})));
        throw new Error(body.error || `Topics request failed (HTTP ${response.status}).`);
    }
    return (await response.json());
}
function formatTopics(result) {
    if (result.topics.length === 0)
        return "No topics yet. Send some traces first.";
    const lines = result.topics.map((topic) => `${String(topic.count).padStart(5)}  ${topic.name}  (${Math.round(topic.errorRate * 100)}% errors, e.g. ${topic.sampleRunIds.slice(0, 3).join(", ")})`);
    if (result.sampled)
        lines.push("Only the newest traces were grouped.");
    return lines.join("\n");
}
