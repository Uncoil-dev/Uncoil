import { readEnv } from "./env";

type Node = { fs: typeof import("fs"); path: typeof import("path"); os: typeof import("os"); crypto: typeof import("crypto") };

/** A spool file stops taking new spans past this size; those spans are still sent, just not kept on disk. */
export const MAX_SPOOL_FILE_BYTES = 10 * 1024 * 1024;
/** A full spool file is rewritten only when that frees at least this much. */
const MIN_COMPACT_BYTES = MAX_SPOOL_FILE_BYTES / 4;
/** Spool files older than this are deleted unread on the next start, whatever key wrote them. */
const MAX_SPOOL_AGE_MS = 7 * 24 * 60 * 60 * 1000;

export function nodeModules(): Node | null {
  if (typeof process === "undefined" || !process.versions?.node || typeof process.getBuiltinModule !== "function") return null;
  const mods = { fs: process.getBuiltinModule("node:fs"), path: process.getBuiltinModule("node:path"), os: process.getBuiltinModule("node:os"), crypto: process.getBuiltinModule("node:crypto") };
  return mods.fs && mods.path && mods.os && mods.crypto ? mods : null;
}

let fileCounter = 0;

/**
 * Crash-safe copy of spans on disk. Each span is appended to a JSONL file before it is sent, and a
 * `{"done":spanId}` line follows once Uncoil answers, so the spans of a process that crashed or lost
 * its network are sent by the next client that starts with the same API key.
 */
export class Spool {
  private bytes = 0;
  private open = new Map<string, string>();
  /** Room the spans in `open` take in the file; the rest of `bytes` can be freed by a compact. */
  private openBytes = 0;
  private broken = false;

  private constructor(private node: Node, private dir: string, private prefix: string, private file: string) {}

  /** Off unless the app asks for it: `option` true, "on" or a folder path, or UNCOIL_SPOOL=on. UNCOIL_SPOOL_DIR only picks the folder. */
  static create(apiKey: string, option: boolean | string | undefined): Spool | null {
    try {
      const node = nodeModules();
      const text = typeof option === "string" ? option.trim() : "";
      const turnedOn = option === undefined || option === null ? /^(1|true|yes|on)$/i.test((readEnv("UNCOIL_SPOOL") ?? "").trim()) : option === true || !/^(|0|false|no|off)$/i.test(text);
      if (!node || !apiKey || !turnedOn) return null;
      const dir = text && !/^(1|true|yes|on)$/i.test(text) ? text : readEnv("UNCOIL_SPOOL_DIR")?.trim() || node.path.join(node.os.homedir() || node.os.tmpdir(), ".uncoil", "spool");
      // Files are grouped by key without writing the key to disk; the Python SDK derives the same prefix.
      const prefix = node.crypto.pbkdf2Sync(apiKey, "uncoil-spool", 10_000, 6, "sha256").toString("hex");
      const file = node.path.join(dir, `${prefix}.${process.pid}.${Date.now()}-${fileCounter++}.jsonl`);
      return new Spool(node, dir, prefix, file);
    } catch {
      return null; // no home folder or a partial Node.js shim: run without a disk copy
    }
  }

  private append(line: string) {
    if (this.broken) return;
    try {
      // Spans can hold prompts, so only the user who runs the app may read them.
      if (this.bytes === 0) this.node.fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      this.node.fs.appendFileSync(this.file, line + "\n", { mode: 0o600 });
      this.bytes += Buffer.byteLength(line) + 1;
    } catch {
      // A read-only or full disk (serverless, locked-down containers) turns the spool off; sending goes on.
      this.broken = true;
    }
  }

  /** False once the disk turned out to be unusable. */
  get keepsSpans() { return !this.broken; }

  /** Keep a span on disk until `done` is called for it. */
  write(spanId: string, json: string) {
    if (this.broken) return; // nothing is kept on disk, so nothing is kept in memory either
    const size = Buffer.byteLength(json) + 1;
    // Answered spans only take room until the next compact, so a busy app clears them before giving up on the disk copy.
    // It rewrites the whole file, so it has to free a good part of it: otherwise every span of a full spool would rewrite it again.
    if (this.bytes + size > MAX_SPOOL_FILE_BYTES && this.bytes - this.openBytes >= MIN_COMPACT_BYTES) this.compact();
    if (this.bytes + size > MAX_SPOOL_FILE_BYTES) return;
    this.forget(spanId);
    this.open.set(spanId, json);
    this.openBytes += size;
    this.append(json);
  }

  /** Uncoil answered for this span, so it is not sent again after a crash. */
  done(spanId: string) {
    if (this.forget(spanId)) this.append(JSON.stringify({ done: spanId }));
  }

  private forget(spanId: string) {
    const json = this.open.get(spanId);
    if (json === undefined) return false;
    this.openBytes -= Buffer.byteLength(json) + 1;
    return this.open.delete(spanId);
  }

  /** Rewrite the file with only the spans Uncoil has not answered for yet; a temp file and rename keep it whole through a crash. */
  compact() {
    if (this.broken || this.bytes === 0) return;
    try {
      if (this.open.size === 0) { this.node.fs.rmSync(this.file, { force: true }); this.bytes = 0; return; }
      const text = [...this.open.values()].join("\n") + "\n";
      this.node.fs.writeFileSync(`${this.file}.tmp`, text, { mode: 0o600 });
      this.node.fs.renameSync(`${this.file}.tmp`, this.file);
      this.bytes = Buffer.byteLength(text);
    } catch { this.broken = true; }
  }

  /**
   * Claim the spool files of processes with this key that are gone and return their unanswered spans.
   * Call `release` once those spans are in this spool, so they stay on disk while they are sent again.
   * At most half a file's worth is claimed per start; the rest waits for the next one.
   */
  takeAbandoned(): { spans: Record<string, unknown>[]; release: () => void } {
    const { fs, path } = this.node;
    const spans: Record<string, unknown>[] = [];
    const claimedFiles: string[] = [];
    const release = () => { for (const file of claimedFiles) fs.rmSync(file, { force: true }); };
    let names: string[];
    let startedAt: number;
    try { names = fs.readdirSync(this.dir); startedAt = Date.now() - process.uptime() * 1000; } catch { return { spans, release }; }
    let budget = MAX_SPOOL_FILE_BYTES / 2;
    for (const name of names) {
      if (budget <= 0) break;
      // A crash during a replay or a rewrite leaves a .claim or .tmp file, which is only cleaned up.
      const match = name.match(/^([0-9a-f]{12})\.(\d+)\.[\w-]+\.jsonl(\.claim-\d+|\.tmp)?$/);
      const full = path.join(this.dir, name);
      if (!match || full === this.file) continue;
      try {
        const { mtimeMs } = fs.statSync(full);
        if (Date.now() - mtimeMs > MAX_SPOOL_AGE_MS) { fs.rmSync(full, { force: true }); continue; }
        if (match[1] !== this.prefix || match[3]) continue;
        // Our own pid on a file older than this process means an earlier run (a restarted container) left it.
        const pid = Number(match[2]);
        if (pid === process.pid ? mtimeMs >= startedAt : processAlive(pid)) continue;
        const claimed = `${full}.claim-${process.pid}`;
        fs.renameSync(full, claimed);
        claimedFiles.push(claimed);
        const text = fs.readFileSync(claimed, "utf8");
        budget -= Buffer.byteLength(text);
        const lines = text.split("\n");
        const pending = new Map<string, Record<string, unknown>>();
        for (const line of lines) {
          let item: Record<string, unknown>;
          try { item = JSON.parse(line); } catch { continue; } // a line cut off by the crash
          if (typeof item?.done === "string") pending.delete(item.done);
          else if (typeof item?.spanId === "string") pending.set(item.spanId, item);
        }
        spans.push(...pending.values());
      } catch { /* another process claimed it first */ }
    }
    return { spans, release };
  }
}

function processAlive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}
