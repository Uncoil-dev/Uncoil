// Picks the next release version from the conventional commit messages merged
// since the newest vX.Y.Z tag: a "!" type or a BREAKING CHANGE footer is major,
// feat is minor, fix/perf/security/revert are patch, anything else releases nothing.
// Before 1.0.0 a breaking change is a minor release, as semver allows for 0.x.
//
// Run from a checkout with tags: prints "<previous tag> <next version>", or
// nothing when no release is due. Pass --leave-zero to go from 0.x to 1.0.0.

import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

const RANK = { patch: 1, minor: 2, major: 3 };
const HEADER = /^([a-z]+)(\([^)]*\))?(!)?: /;

/** One commit message's bump, or null when it changes nothing a release covers. */
function commitBump(message) {
  const match = HEADER.exec(message);
  if (!match) return null;
  if (match[3] || /^BREAKING[ -]CHANGE: /m.test(message)) return "major";
  if (match[1] === "feat") return "minor";
  if (["fix", "perf", "security", "revert"].includes(match[1])) return "patch";
  return null;
}

/** The largest bump across commit messages, or null when none needs a release. */
export function releaseBump(messages) {
  let best = null;
  for (const message of messages) {
    const bump = commitBump(message);
    if (bump && (!best || RANK[bump] > RANK[best])) best = bump;
  }
  return best;
}

/** The version after `version`. Only `leaveZero` moves 0.x to 1.0.0. */
export function nextVersion(version, bump, { leaveZero = false } = {}) {
  const [major, minor, patch] = version.split(".").map(Number);
  if (major === 0 && leaveZero) return "1.0.0";
  if (major === 0 && bump === "major") return `0.${minor + 1}.0`;
  if (bump === "major") return `${major + 1}.0.0`;
  if (bump === "minor") return `${major}.${minor + 1}.0`;
  return `${major}.${minor}.${patch + 1}`;
}

/** The highest well-formed vX.Y.Z tag, or null. */
export function latestVersionTag(tags) {
  const parsed = tags
    .filter((tag) => /^v\d+\.\d+\.\d+$/.test(tag))
    .map((tag) => ({ tag, parts: tag.slice(1).split(".").map(Number) }));
  parsed.sort((a, b) => b.parts[0] - a.parts[0] || b.parts[1] - a.parts[1] || b.parts[2] - a.parts[2]);
  return parsed[0]?.tag ?? null;
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  const git = (...args) => execFileSync("git", args, { encoding: "utf8" });
  const tag = latestVersionTag(git("tag", "--list").split("\n").filter(Boolean));
  if (!tag) throw new Error("No vX.Y.Z tag found");
  const messages = git("log", "--format=%B%x00", `${tag}..HEAD`).split("\0").map((m) => m.trim()).filter(Boolean);
  const bump = releaseBump(messages);
  const leaveZero = process.argv.includes("--leave-zero");
  if (bump) console.log(`${tag} ${nextVersion(tag.slice(1), bump, { leaveZero })}`);
}
