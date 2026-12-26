import { readEnv, workingDirectory } from "./env";
import { nodeModules } from "./spool";

/** Files that mark the folder of one agent's project. */
const PROJECT_FILES = ["package.json", "pyproject.toml", "requirements.txt", "setup.py", ".git"];
/** How many of the newest run ids the setup check asks about. */
const KEEP = 50;
const MAX_FILE_BYTES = 64 * 1024;
/** Line that marks the start of a process. Runs above it say nothing about the code that runs now. */
const START = "#start";

// Read once when the SDK loads, so an agent that changes directory later still counts as the agent of this folder.
let startFolder: string | undefined;
try { startFolder = workingDirectory(); } catch { /* the folder was deleted */ }
const written = new Set<string>();
let broken = false;
let started = false;

/** The file with this project folder's run ids. It is named after a hash of the folder; the Python SDK derives the same name. */
function runsFile(cwd: string | undefined) {
  const node = nodeModules();
  if (!node || !cwd) return null;
  const { fs, path, os, crypto } = node;
  if (!path.isAbsolute(os.homedir())) return null; // no home folder is known
  const home = fs.existsSync(os.homedir()) ? fs.realpathSync(os.homedir()) : os.homedir();
  let folder = fs.realpathSync(cwd);
  // A file in the home folder or above says nothing about which project this is.
  for (let dir = folder; dir !== home && dir !== path.dirname(dir); dir = path.dirname(dir)) {
    if (PROJECT_FILES.some((name) => fs.existsSync(path.join(dir, name)))) { folder = dir; break; }
  }
  const dir = path.join(home, ".uncoil", "runs");
  return { fs, dir, file: path.join(dir, `${crypto.createHash("sha256").update(folder).digest("hex").slice(0, 16)}.txt`) };
}
let target: ReturnType<typeof runsFile> | undefined;

const lastIds = (text: string) => {
  const lines = text.split("\n").filter(Boolean);
  return [...new Set(lines.slice(lines.lastIndexOf(START) + 1).reverse())].slice(0, KEEP);
};

/**
 * True when the app (`spool: false`) or its environment (UNCOIL_SPOOL=off) asked the SDK to write nothing to disk. The notes hold
 * run ids, never prompts or answers, so they do not need the spool to be on.
 */
export function notesAreOff(option: boolean | string | null | undefined) {
  const value = option ?? readEnv("UNCOIL_SPOOL");
  return value === false || (typeof value === "string" && /^(0|false|no|off)$/i.test(value.trim()));
}

/** Adds a line to the file. Never throws: without the file, the setup check needs the name of the agent's run. */
function append(line: string) {
  if (broken) return;
  try {
    target ??= runsFile(startFolder);
    if (!target) { broken = true; return; }
    if (written.size === 0) target.fs.mkdirSync(target.dir, { recursive: true, mode: 0o700 });
    target.fs.appendFileSync(target.file, `${line}\n`, { mode: 0o600 });
  } catch {
    broken = true; // a read-only disk
  }
}

/** Notes once per process that the SDK was switched on, so an older run does not pass for one of this process. */
export function noteStart() {
  if (started || notesAreOff(undefined)) return;
  started = true;
  append(START);
}

/**
 * Notes a run id in a small file in the user's home folder, so the setup check can later ask Uncoil about the runs this
 * folder's agent made and not take another agent's run for it. Only the setup check reads the file. Never throws.
 */
export function rememberRun(runId: string) {
  if (broken || written.has(runId) || runId === START || /\n/.test(runId) || runId.length > 200) return;
  append(runId);
  try {
    if (target && written.size % 500 === 0 && target.fs.statSync(target.file).size > MAX_FILE_BYTES) {
      target.fs.writeFileSync(target.file, `${lastIds(target.fs.readFileSync(target.file, "utf8")).reverse().join("\n")}\n`, { mode: 0o600 });
    }
  } catch { /* the file is trimmed next time */ }
  if (written.size >= 1000) written.clear();
  written.add(runId);
}

/**
 * Ids of the runs made from the current folder since the SDK last started there, newest first. `silent` is true when it
 * started and has recorded none since.
 */
export function recentRuns(): { runs: string[]; silent: boolean } {
  try {
    const own = runsFile(workingDirectory());
    const runs = own ? lastIds(own.fs.readFileSync(own.file, "utf8")) : [];
    return { runs, silent: !!own && runs.length === 0 };
  } catch {
    return { runs: [], silent: false };
  }
}
