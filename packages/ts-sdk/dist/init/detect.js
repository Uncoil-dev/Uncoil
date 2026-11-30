"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.detectProject = detectProject;
exports.formatProject = formatProject;
const node_fs_1 = require("node:fs");
const node_path_1 = require("node:path");
const LOCKFILES = [
    ["pnpm-lock.yaml", "pnpm"],
    ["yarn.lock", "yarn"],
    ["bun.lock", "bun"],
    ["bun.lockb", "bun"],
    ["package-lock.json", "npm"],
];
/** Reads package.json and a few well-known files in `dir`. Never writes anything. */
function detectProject(dir) {
    const pkgPath = (0, node_path_1.join)(dir, "package.json");
    if (!(0, node_fs_1.existsSync)(pkgPath))
        return { ok: false, message: "No package.json found here. Run this in your project folder." };
    let pkg;
    try {
        pkg = JSON.parse((0, node_fs_1.readFileSync)(pkgPath, "utf8"));
    }
    catch {
        return { ok: false, message: "package.json is not valid JSON." };
    }
    const deps = { ...pkg.dependencies, ...pkg.devDependencies };
    const has = (name) => name in deps;
    const exists = (file) => (0, node_fs_1.existsSync)((0, node_path_1.join)(dir, file));
    const language = has("typescript") || exists("tsconfig.json") ? "typescript" : "javascript";
    const framework = has("next") ? "nextjs" : has("vite") ? "vite" : "node";
    const declared = typeof pkg.packageManager === "string" ? pkg.packageManager.split("@")[0] : "";
    const packageManager = (["npm", "pnpm", "yarn", "bun"].includes(declared) ? declared
        : LOCKFILES.find(([file]) => exists(file))?.[1] ?? "npm");
    const libraries = [];
    if (has("openai"))
        libraries.push("openai");
    if (has("@anthropic-ai/sdk"))
        libraries.push("anthropic");
    if (has("ai"))
        libraries.push("vercel-ai");
    if (has("langchain") || Object.keys(deps).some((d) => d.startsWith("@langchain/")))
        libraries.push("langchain");
    const startupFile = findStartupFile(framework, language, pkg, exists);
    return { ok: true, project: { language, framework, packageManager, libraries, startupFile, startupFileExists: exists(startupFile) } };
}
function findStartupFile(framework, language, pkg, exists) {
    const ext = language === "typescript" ? ["ts", "js"] : ["js", "ts"];
    const first = (names) => names.find(exists);
    if (framework === "nextjs") {
        const base = exists("src/app") || exists("src/pages") ? "src/" : "";
        return first(ext.map((e) => `${base}instrumentation.${e}`)) ?? `${base}instrumentation.${ext[0]}`;
    }
    if (framework === "vite") {
        const names = ["main", "index"].flatMap((n) => [`src/${n}.${ext[0]}x`, `src/${n}.${ext[0]}`, `src/${n}.${ext[1]}x`, `src/${n}.${ext[1]}`]);
        return first(names) ?? `src/main.${ext[0]}`;
    }
    const declared = typeof pkg.main === "string" ? pkg.main.replace(/^\.\//, "") : undefined;
    if (declared && exists(declared))
        return declared;
    return first(["src/index", "index", "src/main", "main", "src/server", "server", "src/app", "app"].flatMap((n) => ext.map((e) => `${n}.${e}`)))
        ?? `src/index.${ext[0]}`;
}
const FRAMEWORK_LABEL = { nextjs: "Next.js", vite: "Vite", node: "Node" };
const LIBRARY_LABEL = { openai: "OpenAI", anthropic: "Anthropic", "vercel-ai": "Vercel AI SDK", langchain: "LangChain" };
/** One line, e.g. "TypeScript · Next.js · pnpm · OpenAI · tracing goes in instrumentation.ts (new file)". */
function formatProject(project) {
    const libs = project.libraries.length ? project.libraries.map((l) => LIBRARY_LABEL[l]).join(" + ") : "no model library found";
    const where = `tracing goes in ${project.startupFile}${project.startupFileExists ? "" : " (new file)"}`;
    return [project.language === "typescript" ? "TypeScript" : "JavaScript", FRAMEWORK_LABEL[project.framework], project.packageManager, libs, where].join(" · ");
}
