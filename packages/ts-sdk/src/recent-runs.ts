import { workingDirectory } from "./env";
import { nodeModules } from "./spool";

/** Files that mark the folder of one agent's project. */
const PROJECT_FILES = ["package.json", "pyproject.toml", "requirements.txt", "setup.py", ".git"];
/** How many of the newest run ids the setup check asks about. */
const KEEP = 50;
const MAX_FILE_BYTES = 64 * 1024;

// Read once when the SDK loads, so an agent that changes directory later still counts as the agent of this folder.
let startFolder: string | undefined;
try { startFolder = workingDirectory(); } catch { /* the folder was deleted */ }
const written = new Set<string>();
let broken = false;

/** The file with this project folder's run ids. It is named after a hash of the folder; the Python SDK derives the same name. */
function runsFile(cwd: string | undefined) {
  const node = nodeModules();
  if (!node || !cwd) return null;
  const { fs, path, os, crypto } = node;
  const home = os.homedir();
  let folder = fs.realpathSync(cwd);
  // A file in the home folder or above says nothing about which project this is.
  for (let dir = folder; dir !== home && dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (PROJECT_FILES.some((name) => fs.existsSync(path.join(dir, name)))) { folder = dir; break; }
  }
  const dir = path.join(home, ".uncoil", "runs");
  return { fs, dir, file: path.join(dir, `${crypto.createHash("sha256").update(folder).digest("hex").slice(0, 16)}.txt`) };
}
let target: ReturnType<typeof runsFile> | undefined;

const lastIds = (text: string) => [...new Set(text.split("\n").filter(Boolean).reverse())].slice(0, KEEP);

/**
 * Notes a run id in a small file in the user's home folder, so the setup check can later ask Uncoil about the runs this
 * folder's agent made and not take another agent's run for it. Only the setup check reads the file. Never throws.
 */
export function rememberRun(runId: string) {
  if (broken || written.has(runId) || /\n/.test(runId) || runId.length > 200) return;
  try {
    target ??= runsFile(startFolder);
    if (!target) { broken = true; return; }
    if (written.size === 0) target.fs.mkdirSync(target.dir, { recursive: true, mode: 0o700 });
    target.fs.appendFileSync(target.file, `${runId}\n`, { mode: 0o600 });
    if (written.size % 500 === 0 && target.fs.statSync(target.file).size > MAX_FILE_BYTES) {
      target.fs.writeFileSync(target.file, `${lastIds(target.fs.readFileSync(target.file, "utf8")).reverse().join("\n")}\n`, { mode: 0o600 });
    }
    if (written.size >= 1000) written.clear();
    written.add(runId);
  } catch {
    broken = true; // a read-only disk: the setup check then needs the name of the agent's run
  }
}

/** Ids of the newest runs made from the current folder, newest first. Empty when none were noted. */
export function recentRuns(): string[] {
  try {
    const own = runsFile(workingDirectory());
    return own ? lastIds(own.fs.readFileSync(own.file, "utf8")) : [];
  } catch {
    return [];
  }
}
