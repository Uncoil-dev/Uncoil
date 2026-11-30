"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.readEnv = readEnv;
exports.workingDirectory = workingDirectory;
/** Reads an environment variable, returning undefined on runtimes with no `process` global (Cloudflare Workers without Node compatibility, browsers). */
function readEnv(name) {
    return typeof process === "undefined" ? undefined : process.env?.[name];
}
/** The working directory, or undefined where the runtime has no filesystem to read env files from. */
function workingDirectory() {
    return typeof process !== "undefined" && typeof process.cwd === "function" ? process.cwd() : undefined;
}
