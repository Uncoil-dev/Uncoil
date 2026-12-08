// Compares the direct dependency versions of package-lock.json (Docker) and
// pnpm-lock.yaml (CI). Both must resolve every direct dependency to the same version.

/** Direct dependencies of the root package in package-lock.json: { name: version }. */
export function npmDirectVersions(lockText) {
  const lock = JSON.parse(lockText);
  const root = lock.packages?.[""] ?? {};
  const names = new Set([
    ...Object.keys(root.dependencies ?? {}),
    ...Object.keys(root.devDependencies ?? {}),
    ...Object.keys(root.optionalDependencies ?? {}),
  ]);
  const out = {};
  for (const name of names) out[name] = lock.packages?.[`node_modules/${name}`]?.version;
  return out;
}

/** Direct dependencies of the root importer in pnpm-lock.yaml (v9): { name: version }. */
export function pnpmDirectVersions(lockText) {
  const out = {};
  let inRoot = false;
  let name = null;
  for (const line of lockText.split(/\r?\n/)) {
    if (/^\S/.test(line)) inRoot = false;
    if (/^  \.:\s*$/.test(line)) { inRoot = true; continue; }
    if (!inRoot) continue;
    if (/^  \S/.test(line)) { inRoot = false; continue; }
    const dep = line.match(/^ {6}(?:'([^']+)'|"([^"]+)"|([^\s:'"][^:]*)):\s*$/);
    if (dep) { name = dep[1] ?? dep[2] ?? dep[3]; continue; }
    const ver = line.match(/^ {8}version:\s*(.+?)\s*$/);
    if (ver && name) {
      out[name] = ver[1].replace(/^['"]|['"]$/g, "").replace(/\(.*$/, "");
      name = null;
    }
  }
  return out;
}

/** Returns human-readable mismatch lines; empty when in sync. */
export function diffVersions(npm, pnpm) {
  const problems = [];
  for (const name of [...new Set([...Object.keys(npm), ...Object.keys(pnpm)])].sort()) {
    if (npm[name] === undefined) problems.push(`${name}: only in pnpm-lock.yaml (${pnpm[name]})`);
    else if (pnpm[name] === undefined) problems.push(`${name}: only in package-lock.json (${npm[name]})`);
    else if (npm[name] !== pnpm[name])
      problems.push(`${name}: package-lock.json has ${npm[name]}, pnpm-lock.yaml has ${pnpm[name]}`);
  }
  return problems;
}
