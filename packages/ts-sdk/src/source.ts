import { nodeModules } from "./spool";

/** Files that mark the folder of one agent's project. */
const PROJECT_FILES = ["package.json", "pyproject.toml", "requirements.txt", "setup.py", ".git"];
let known: { cwd: string; source: string | undefined } | undefined;

/**
 * A short hash of this machine and project folder. Every step carries it in its metadata, so the setup check can tell this
 * agent's runs from those of other agents in the same Uncoil project. Undefined where there is no file system to read
 * (browsers, edge runtimes, Node.js before 20.16). The Python SDK derives the same value.
 */
export function agentSource(): string | undefined {
  try {
    const node = nodeModules();
    if (!node) return undefined;
    const cwd = process.cwd();
    if (known?.cwd === cwd) return known.source;
    const { fs, path, os, crypto } = node;
    const start = fs.realpathSync(cwd);
    const home = os.homedir();
    let folder = start;
    // A file in the home folder or above says nothing about which project this is.
    for (let dir = start; dir !== home && dir !== path.dirname(dir); dir = path.dirname(dir)) {
      if (PROJECT_FILES.some((name) => fs.existsSync(path.join(dir, name)))) { folder = dir; break; }
    }
    const hash = crypto.createHash("sha256").update(`${os.hostname()}\n${folder}`).digest("hex").slice(0, 16);
    // Letters only: a long row of digits would be masked as a phone number before it is stored.
    known = { cwd, source: hash.replace(/\d/g, (digit) => "ghijklmnop"[Number(digit)]) };
    return known.source;
  } catch {
    return undefined;
  }
}
