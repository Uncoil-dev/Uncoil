"use strict";
// Release detection: picks a release label when the caller did not set one.
Object.defineProperty(exports, "__esModule", { value: true });
exports.GIT_TIMEOUT_MS = exports.PLATFORM_RELEASE_VARIABLES = void 0;
exports.lookupGitRelease = lookupGitRelease;
exports.localGitRelease = localGitRelease;
exports.resetGitReleaseCache = resetGitReleaseCache;
exports.resolveRelease = resolveRelease;
/** Deploy platform -> environment variable holding the commit being deployed. */
exports.PLATFORM_RELEASE_VARIABLES = {
    vercel: "VERCEL_GIT_COMMIT_SHA",
    railway: "RAILWAY_GIT_COMMIT_SHA",
    render: "RENDER_GIT_COMMIT",
    netlify: "COMMIT_REF",
    cloudflare_pages: "CF_PAGES_COMMIT_SHA",
    github_actions: "GITHUB_SHA",
    gitlab_ci: "CI_COMMIT_SHA",
};
exports.GIT_TIMEOUT_MS = 200;
function shorten(value) {
    return /^[0-9a-f]{40}$/i.test(value) ? value.slice(0, 7) : value;
}
/** Node's execFileSync, loaded lazily so edge and browser bundles never touch child_process. */
function loadExecFileSync() {
    if (typeof process === "undefined" || !process.versions?.node || typeof process.getBuiltinModule !== "function")
        return null;
    return process.getBuiltinModule("node:child_process")?.execFileSync ?? null;
}
/** Short HEAD of the current checkout, or undefined. Never throws. */
function lookupGitRelease(exec = loadExecFileSync()) {
    if (!exec)
        return undefined;
    try {
        const out = exec("git", ["rev-parse", "--short", "HEAD"], { timeout: exports.GIT_TIMEOUT_MS, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
        return String(out).trim() || undefined;
    }
    catch {
        return undefined;
    }
}
let gitChecked = false;
let gitRelease;
/** The git lookup runs at most once per process. */
function localGitRelease(exec) {
    if (!gitChecked) {
        gitChecked = true;
        gitRelease = exec === undefined ? lookupGitRelease() : lookupGitRelease(exec);
    }
    return gitRelease;
}
function resetGitReleaseCache() {
    gitChecked = false;
    gitRelease = undefined;
}
/** Explicit value, then UNCOIL_RELEASE (and its legacy name), then platform commit variables, then local git. */
function resolveRelease(explicit, env = typeof process === "undefined" ? {} : process.env, git = localGitRelease) {
    if (explicit)
        return explicit;
    const configured = (env.UNCOIL_RELEASE || env.TRACIFY_RELEASE || "").trim();
    if (configured)
        return configured;
    for (const name of Object.values(exports.PLATFORM_RELEASE_VARIABLES)) {
        const value = (env[name] || "").trim();
        if (value)
            return shorten(value);
    }
    return git();
}
