import { readEnv } from "./env";

type Node = { fs: typeof import("fs"); path: typeof import("path"); os: typeof import("os"); crypto: typeof import("crypto") };

/** A spool file stops taking new spans past this size; those spans are still sent, just not kept on disk. */
export const MAX_SPOOL_FILE_BYTES = 10 * 1024 * 1024;
/** Spool files older than this are deleted unread on the next start. */
const MAX_SPOOL_AGE_MS = 7 * 24 * 60 * 60 * 1000;

function nodeModules(): Node | null {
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
  private broken = false;

  private constructor(private node: Node, private dir: string, private prefix: string, private file: string) {}

  /** `option` false turns the spool off, a string picks the folder. UNCOIL_SPOOL=off and UNCOIL_SPOOL_DIR do the same. */
  static create(apiKey: string, option: boolean | string | undefined): Spool | null {
    const node = nodeModules();
    if (!node || !apiKey || option === false) return null;
    if (typeof option !== "string" && /^(0|false|no|off)$/i.test((readEnv("UNCOIL_SPOOL") ?? "").trim())) return null;
    const dir = typeof option === "string" && option ? option : readEnv("UNCOIL_SPOOL_DIR")?.trim() || node.path.join(node.os.homedir() || node.os.tmpdir(), ".uncoil", "spool");
    const prefix = node.crypto.createHash("sha256").update(apiKey).digest("hex").slice(0, 12);
    const file = node.path.join(dir, `${prefix}.${process.pid}.${Date.now()}-${fileCounter++}.jsonl`);
    return new Spool(node, dir, prefix, file);
  }

  private append(line: string) {
    if (this.broken) return;
    try {
      if (this.bytes === 0) this.node.fs.mkdirSync(this.dir, { recursive: true });
      this.node.fs.appendFileSync(this.file, line + "\n");
      this.bytes += line.length + 1;
    } catch {
      // A read-only or full disk (serverless, locked-down containers) turns the spool off; sending goes on.
      this.broken = true;
    }
  }

  /** Keep a span on disk until `done` is called for it. */
  write(spanId: string, json: string) {
    // Answered spans only take room until the next compact, so a busy app clears them before giving up on the disk copy.
    if (this.bytes + json.length > MAX_SPOOL_FILE_BYTES) this.compact();
    if (this.bytes + json.length > MAX_SPOOL_FILE_BYTES) return;
    this.open.set(spanId, json);
    this.append(json);
  }

  /** Uncoil answered for this span, so it is not sent again after a crash. */
  done(spanId: string) {
    if (!this.open.delete(spanId)) return;
    this.append(JSON.stringify({ done: spanId }));
  }

  /** Rewrite the file with only the spans Uncoil has not answered for yet; a temp file and rename keep it whole through a crash. */
  compact() {
    if (this.broken || this.bytes === 0) return;
    try {
      if (this.open.size === 0) { this.node.fs.rmSync(this.file, { force: true }); this.bytes = 0; return; }
      const text = [...this.open.values()].join("\n") + "\n";
      this.node.fs.writeFileSync(`${this.file}.tmp`, text);
      this.node.fs.renameSync(`${this.file}.tmp`, this.file);
      this.bytes = text.length;
    } catch { this.broken = true; }
  }

  /** Claim the spool files of processes with this key that are gone and return their unanswered spans. */
  takeAbandoned(): Record<string, unknown>[] {
    const { fs, path } = this.node;
    let names: string[];
    try { names = fs.readdirSync(this.dir); } catch { return []; }
    const startedAt = Date.now() - process.uptime() * 1000;
    const spans: Record<string, unknown>[] = [];
    for (const name of names) {
      const match = name.match(/^([0-9a-f]{12})\.(\d+)\.[\w-]+\.jsonl$/);
      const full = path.join(this.dir, name);
      if (!match || match[1] !== this.prefix || full === this.file) continue;
      try {
        const { mtimeMs } = fs.statSync(full);
        if (Date.now() - mtimeMs > MAX_SPOOL_AGE_MS) { fs.rmSync(full, { force: true }); continue; }
        // Our own pid on a file older than this process means an earlier run (a restarted container) left it.
        const pid = Number(match[2]);
        if (pid === process.pid ? mtimeMs >= startedAt : processAlive(pid)) continue;
        const claimed = `${full}.claim-${process.pid}`;
        fs.renameSync(full, claimed);
        const lines = fs.readFileSync(claimed, "utf8").split("\n");
        fs.rmSync(claimed, { force: true });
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
    return spans;
  }
}

function processAlive(pid: number) {
  try { process.kill(pid, 0); return true; } catch (error) { return (error as NodeJS.ErrnoException).code === "EPERM"; }
}
