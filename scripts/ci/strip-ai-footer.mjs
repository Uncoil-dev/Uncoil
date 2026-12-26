// Removes AI tool footers ("Generated with ...", session links, co-author
// trailers) from issue, pull request, review and comment text, so public
// text reads as the maintainer's own. Runs on every new or edited text and,
// on a schedule or by hand, over older text.
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const FOOTER_LINE =
  /(generated (with|by) \[?claude code|claude\.ai\/code|claude\.com\/claude-code|claude-session:|co-authored-by:\s*claude)/i;
const TRAILING_RULE = /^\s*(---+|\*\*\*+|___+)?\s*$/;

export function stripFooter(body) {
  if (typeof body !== "string" || !FOOTER_LINE.test(body)) return body;
  const lines = body.split("\n").filter((line) => !FOOTER_LINE.test(line));
  while (lines.length && TRAILING_RULE.test(lines[lines.length - 1]))
    lines.pop();
  return lines.join("\n");
}

async function api(method, path, body) {
  const res = await fetch(`https://api.github.com/${path}`, {
    method,
    headers: {
      authorization: `Bearer ${process.env.GITHUB_TOKEN}`,
      accept: "application/vnd.github+json",
      "content-type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok)
    throw new Error(`${method} ${path}: ${res.status} ${await res.text()}`);
  return res.status === 204 ? null : res.json();
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Returns [method, path, body] for the text the event carries, or null.
export function targetFor(name, event, repo) {
  const r = `repos/${repo}`;
  if (name === "pull_request" || name === "pull_request_target")
    return [
      "PATCH",
      `${r}/issues/${event.pull_request.number}`,
      event.pull_request.body,
    ];
  if (name === "issues")
    return ["PATCH", `${r}/issues/${event.issue.number}`, event.issue.body];
  if (name === "issue_comment")
    return [
      "PATCH",
      `${r}/issues/comments/${event.comment.id}`,
      event.comment.body,
    ];
  if (name === "pull_request_review_comment")
    return [
      "PATCH",
      `${r}/pulls/comments/${event.comment.id}`,
      event.comment.body,
    ];
  if (name === "pull_request_review")
    return [
      "PUT",
      `${r}/pulls/${event.pull_request.number}/reviews/${event.review.id}`,
      event.review.body,
    ];
  return null;
}

// Yields every item of a paged list. `list` ends in "?" or "&".
async function* pagesOf(list) {
  for (let page = 1; ; page++) {
    const items = await api("GET", `${list}per_page=100&page=${page}`);
    if (!items.length) return;
    yield* items;
  }
}

// Yields [method, path, body] for every text the sweep covers.
async function* sweepTargets(repo, since) {
  const r = `repos/${repo}`;
  const query = `sort=updated&${since ? `since=${since}&` : ""}`;
  for await (const issue of pagesOf(`${r}/issues?state=all&${query}`))
    yield ["PATCH", `${r}/issues/${issue.number}`, issue.body];
  for (const kind of ["issues", "pulls"])
    for await (const comment of pagesOf(`${r}/${kind}/comments?${query}`))
      yield ["PATCH", `${r}/${kind}/comments/${comment.id}`, comment.body];
  // Events on fork pull requests get a read-only token, so their reviews can
  // only be edited here. This list has no `since` filter: stop at the first
  // older one. A deleted fork has no head repository.
  const pulls = `${r}/pulls?state=all&sort=updated&direction=desc&`;
  for await (const pull of pagesOf(pulls)) {
    if (since && pull.updated_at < since) break;
    if (pull.head.repo?.full_name === repo) continue;
    const reviews = `${r}/pulls/${pull.number}/reviews`;
    for await (const review of pagesOf(`${reviews}?`))
      yield ["PUT", `${reviews}/${review.id}`, review.body];
  }
}

export async function sweep(repo, since, cap) {
  let edits = 0;
  for await (const [method, path, body] of sweepTargets(repo, since)) {
    const clean = stripFooter(body);
    if (clean === body) continue;
    if (edits >= cap)
      return console.log(
        `Stopped at the cap of ${cap} edits; run again for the rest.`,
      );
    await api(method, path, { body: clean });
    edits++;
    await sleep(2000);
  }
  console.log(`Cleaned ${edits} texts.`);
}

async function main() {
  const name = process.env.GITHUB_EVENT_NAME;
  const repo = process.env.GITHUB_REPOSITORY;
  const event = JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"));
  if (name === "schedule" || name === "workflow_dispatch") {
    const full = event.inputs?.full === "true";
    const since = full ? "" : new Date(Date.now() - 3 * 864e5).toISOString();
    return sweep(repo, since, Number(event.inputs?.cap || 400));
  }
  const target = targetFor(name, event, repo);
  if (!target) return;
  const [method, path, body] = target;
  const clean = stripFooter(body);
  if (clean !== body) await api(method, path, { body: clean });
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
