// Builds and posts the single pull request comment that compares eval results with the main branch.
// Results file: { "cases": [{ "name": string, "passed": boolean }] } (extra fields are ignored).
import { readFileSync } from "node:fs";

export const MARKER = "<!-- uncoil-eval-report -->";

export function summarize(results) {
  const cases = Array.isArray(results?.cases) ? results.cases : [];
  const passed = cases.filter((c) => c.passed === true).length;
  return { total: cases.length, passed, rate: cases.length ? passed / cases.length : 0, byName: new Map(cases.map((c) => [c.name, c.passed === true])) };
}

const pct = (n) => `${(n * 100).toFixed(1)}%`;

export function buildComment(current, baseline) {
  const now = summarize(current);
  const lines = [MARKER, "### Eval results", ""];
  if (now.total === 0) return [...lines, "No eval cases ran."].join("\n");
  lines.push(`**${pct(now.rate)}** passed (${now.passed} of ${now.total})`);
  if (!baseline) return [...lines, "", "No results from `main` to compare with yet."].join("\n");
  const base = summarize(baseline);
  const delta = (now.rate - base.rate) * 100;
  const sign = delta > 0 ? "+" : "";
  lines.push(`main: ${pct(base.rate)} (${base.passed} of ${base.total}), change: ${sign}${delta.toFixed(1)} points`);
  const broke = [...now.byName].filter(([n, ok]) => !ok && base.byName.get(n) === true).map(([n]) => n);
  const fixed = [...now.byName].filter(([n, ok]) => ok && base.byName.get(n) === false).map(([n]) => n);
  if (broke.length) lines.push("", "Newly failing:", ...broke.map((n) => `- ${n}`));
  if (fixed.length) lines.push("", "Newly passing:", ...fixed.map((n) => `- ${n}`));
  return lines.join("\n");
}

/** Updates the existing comment carrying the marker, or creates one. */
export async function upsertComment({ api, repo, pr, token, body }) {
  const headers = { Authorization: `Bearer ${token}`, Accept: "application/vnd.github+json", "Content-Type": "application/json" };
  const base = `${api}/repos/${repo}/issues`;
  for (let page = 1; page <= 10; page++) {
    const res = await fetch(`${base}/${pr}/comments?per_page=100&page=${page}`, { headers });
    if (!res.ok) throw new Error(`Could not list comments (HTTP ${res.status})`);
    const list = await res.json();
    const mine = list.find((c) => typeof c.body === "string" && c.body.startsWith(MARKER));
    if (mine) {
      const r = await fetch(`${base}/comments/${mine.id}`, { method: "PATCH", headers, body: JSON.stringify({ body }) });
      if (!r.ok) throw new Error(`Could not update comment (HTTP ${r.status})`);
      return "updated";
    }
    if (list.length < 100) break;
  }
  const r = await fetch(`${base}/${pr}/comments`, { method: "POST", headers, body: JSON.stringify({ body }) });
  if (!r.ok) throw new Error(`Could not create comment (HTTP ${r.status})`);
  return "created";
}

const readJson = (p) => { try { return JSON.parse(readFileSync(p, "utf8")); } catch { return null; } };

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) {
  const [resultsPath, baselinePath] = process.argv.slice(2);
  const current = readJson(resultsPath);
  if (!current) { console.error(`Could not read eval results from ${resultsPath}`); process.exit(1); }
  const body = buildComment(current, baselinePath ? readJson(baselinePath) : null);
  const pr = process.env.PR_NUMBER;
  if (!pr) { console.log(body); process.exit(0); }
  console.log(await upsertComment({ api: process.env.GITHUB_API_URL || "https://api.github.com", repo: process.env.GITHUB_REPOSITORY, pr, token: process.env.GITHUB_TOKEN, body }));
}
