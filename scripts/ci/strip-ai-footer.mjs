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

async function sweep(repo, since, cap) {
  let edits = 0;
  const lists = [
    [
      `repos/${repo}/issues?state=all&sort=updated`,
      (i) => `repos/${repo}/issues/${i.number}`,
    ],
    [
      `repos/${repo}/issues/comments?sort=updated`,
      (c) => `repos/${repo}/issues/comments/${c.id}`,
    ],
    [
      `repos/${repo}/pulls/comments?sort=updated`,
      (c) => `repos/${repo}/pulls/comments/${c.id}`,
    ],
  ];
  for (const [list, pathOf] of lists) {
    for (let page = 1; ; page++) {
      const items = await api(
        "GET",
        `${list}&per_page=100&page=${page}${since ? `&since=${since}` : ""}`,
      );
      if (!items.length) break;
      for (const item of items) {
        const clean = stripFooter(item.body);
        if (clean === item.body) continue;
        if (edits >= cap)
          return console.log(
            `Stopped at the cap of ${cap} edits; run again for the rest.`,
          );
        await api("PATCH", pathOf(item), { body: clean });
        edits++;
        await sleep(2000);
      }
    }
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
