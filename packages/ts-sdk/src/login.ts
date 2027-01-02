import { constants, generateKeyPairSync, privateDecrypt, type KeyObject } from "crypto";
import { spawn } from "child_process";
import * as fs from "fs";
import * as path from "path";
import { UNCOIL_REGION_HOSTS, type UncoilRegion } from "./index";
import { errorText, unreachable } from "./doctor";
import { decodeEnvFile, loadUncoilEnv } from "./env-file";

export { loadUncoilEnv };

export interface LoginOptions {
  region?: UncoilRegion;
  host?: string;
  /** Create a project with this name instead of picking one in the browser. */
  newProject?: string;
  /** Do not try to open a browser; only print the address and code. */
  browser?: boolean;
  envFile?: string;
  cwd?: string;
  /** Print machine-readable lines instead of text. */
  json?: boolean;
  /** Test hooks. */
  out?: (line: string) => void;
  sleep?: (ms: number) => Promise<void>;
  open?: (url: string) => void;
  now?: () => number;
}

export interface LoginResult {
  ok: boolean;
  message: string;
  projectId?: string;
  projectName?: string;
  envFile?: string;
}

const KEY_NAME = "UNCOIL_API_KEY";
const PROJECT_ID_NAME = "UNCOIL_PROJECT_ID";
const REGION_NAME = "UNCOIL_REGION";
/** Server errors in a row before the terminal stops waiting and reports the problem. */
const MAX_SERVER_ERRORS = 5;

/** Sets or replaces variables in an env file's text and keeps every other line, and the file's line endings, as they were. */
export function upsertEnv(content: string, vars: Record<string, string | undefined>) {
  const eol = content.includes("\r\n") ? "\r\n" : content.includes("\n") || !content.includes("\r") ? "\n" : "\r";
  const lines = content === "" ? [] : content.replace(/\r\n/g, "\n").split(eol === "\r" ? "\r" : "\n");
  if (lines.length && lines[lines.length - 1] === "") lines.pop();
  for (const [name, value] of Object.entries(vars)) {
    const pattern = new RegExp(`^\\s*(export\\s+)?${name}\\s*=`);
    const index = lines.findIndex((line) => pattern.test(line));
    if (value === undefined) { if (index >= 0) lines.splice(index, 1); continue; }
    const next = `${name}=${value}`;
    if (index >= 0) lines[index] = next; else lines.push(next);
  }
  return `${lines.join(eol)}${eol}`;
}

/** True when .gitignore text already keeps this file out of git. */
export function gitignoreCovers(content: string, fileName: string) {
  const base = path.basename(fileName);
  const broad = base.startsWith(".env") ? [".env*", ".env.*", ".env*.local", ".env.*.local", "*.local"] : [];
  return content.split(/\r?\n/).map((line) => line.trim().replace(/^\//, "")).some((line) => Boolean(line) && !line.startsWith("#") && !line.startsWith("!") && (line === base || broad.includes(line)));
}

function insideGitRepo(dir: string) {
  for (let current = path.resolve(dir); ; current = path.dirname(current)) {
    if (fs.existsSync(path.join(current, ".git"))) return true;
    if (path.dirname(current) === current) return false;
  }
}

/** Adds the env file to .gitignore when this is a git repo that would otherwise commit the key. Returns true if it changed the file. */
export function ensureGitignored(dir: string, envFile: string) {
  if (!insideGitRepo(dir)) return false;
  const target = path.join(dir, ".gitignore");
  const raw = fs.existsSync(target) ? fs.readFileSync(target) : Buffer.alloc(0);
  const { text: existing, encoding } = decodeEnvFile(raw);
  const covered = gitignoreCovers(existing, envFile);
  // PowerShell 5's `>` writes UTF-16. Git cannot read a .gitignore in it, so nothing in it is ignored until it is UTF-8.
  const utf16 = (raw[0] === 0xff && raw[1] === 0xfe) || (raw[0] === 0xfe && raw[1] === 0xff);
  if (covered && !utf16) return false;
  const eol = existing.includes("\r\n") ? "\r\n" : "\n";
  const addition = covered ? "" : `${existing === "" || existing.endsWith("\n") ? "" : eol}${path.basename(envFile)}${eol}`;
  fs.writeFileSync(target, existing + addition, encoding);
  return true;
}

/** Opens the address in the person's browser. Failure is fine: the address is always printed too. */
export function openBrowser(url: string) {
  try {
    const command = process.platform === "win32" ? ["cmd", ["/c", "start", "", url]] as const : process.platform === "darwin" ? ["open", [url]] as const : ["xdg-open", [url]] as const;
    const child = spawn(command[0], [...command[1]], { stdio: "ignore", detached: true });
    child.on("error", () => undefined);
    child.unref();
  } catch { /* the printed address still works */ }
}

export function decryptKey(privateKey: KeyObject, encrypted: string) {
  return privateDecrypt({ key: privateKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from(encrypted, "base64")).toString("utf8");
}

function loginHost(options: LoginOptions) {
  const envRegion = process.env.UNCOIL_REGION?.trim().toLowerCase();
  const region = options.region ?? (envRegion === "us" || envRegion === "eu" ? envRegion : "eu");
  return { region, host: (options.host || process.env.UNCOIL_HOST || UNCOIL_REGION_HOSTS[region]).replace(/\/$/, "") };
}

async function post(url: string, body: unknown) {
  const response = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
  let data: any = null;
  try { data = await response.json(); } catch { /* not JSON */ }
  return { status: response.status, data, retryAfterMs: parseRetryAfterMs(response.headers.get("Retry-After")) };
}

/** Seconds from a Retry-After header as milliseconds, or undefined when absent or not a non-negative number. */
function parseRetryAfterMs(value: string | null): number | undefined {
  if (value === null || value.trim() === "") return undefined;
  const seconds = Number(value);
  return Number.isFinite(seconds) && seconds >= 0 ? seconds * 1000 : undefined;
}

/** Browser sign-in for the terminal. Never prints or logs the key; it is written only to the env file. */
export async function runLogin(options: LoginOptions = {}): Promise<LoginResult> {
  const out = options.out ?? ((line: string) => console.log(line));
  const sleep = options.sleep ?? ((ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)));
  const now = options.now ?? Date.now;
  const cwd = options.cwd ?? process.cwd();
  const envFile = options.envFile ?? ".env.local";
  const { region, host } = loginHost(options);
  const say = (event: string, text: string, extra: Record<string, unknown> = {}) => out(options.json ? JSON.stringify({ event, ...extra, message: text }) : text);

  const nodeMajor = Number(process.versions?.node?.split(".")[0]);
  if (typeof fetch !== "function" || nodeMajor < 18) return { ok: false, message: "Uncoil login needs Node 18 or newer." };

  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const spki = publicKey.export({ type: "spki", format: "der" }).toString("base64");

  let started;
  try {
    started = await post(`${host}/api/cli/login/start`, { publicKey: spki, newProjectName: options.newProject });
  } catch (error) {
    let why: { message: string; hint: string };
    try { why = await unreachable(host, errorText(error), 10_000); } catch { why = { message: `"${host}" is not a valid web address.`, hint: "Use --region eu or us, or --host with a full address." }; }
    return { ok: false, message: `${why.message} ${why.hint}` };
  }
  if (started.status === 429) return { ok: false, message: started.data?.error || "Too many sign-in attempts. Try again in a few minutes." };
  if (started.status !== 200 || !started.data?.deviceCode) return { ok: false, message: started.data?.error || `Uncoil could not start the sign-in (${started.status}).` };

  const { deviceCode, userCode, verificationUrl, expiresAt } = started.data as { deviceCode: string; userCode: string; verificationUrl: string; expiresAt: number };
  const interval = Math.max(2, Number(started.data.interval) || 3) * 1000;
  say("waiting", `Open this page to sign in: ${verificationUrl}\nCode: ${userCode}\nWaiting for you to confirm in the browser…`, { url: verificationUrl, code: userCode, expiresAt });
  if (options.browser !== false) (options.open ?? openBrowser)(verificationUrl);

  let waitMs = interval;
  let serverErrors = 0;
  while (now() < expiresAt + 120_000) {
    await sleep(waitMs);
    let polled;
    try { polled = await post(`${host}/api/cli/login/poll`, { deviceCode }); } catch { continue; }
    if (polled.status === 429) { waitMs = Math.min(polled.retryAfterMs ?? waitMs * 2, 15_000); continue; }
    waitMs = interval;
    if (polled.status >= 500) {
      // A short server outage should not end the sign-in, but a lasting one should say so instead of waiting silently.
      if (++serverErrors < MAX_SERVER_ERRORS) continue;
      return { ok: false, message: `Uncoil had a problem on its side (HTTP ${polled.status}${polled.data?.error ? `: ${polled.data.error}` : ""}). Nothing was saved. Run the command again in a few minutes; if it keeps failing, contact support with this message.` };
    }
    serverErrors = 0;
    const status = polled.data?.status;
    if (status === "pending") continue;
    if (status === "denied") return { ok: false, message: "Sign-in was cancelled in the browser." };
    if (status === "expired") return { ok: false, message: "The sign-in code expired. Run the command again." };
    if (polled.status >= 400) return { ok: false, message: `Uncoil refused the sign-in check (HTTP ${polled.status}${polled.data?.error ? `: ${polled.data.error}` : ""}). Nothing was saved. Run the command again.` };
    if (status === "approved") {
      let apiKey: string;
      try { apiKey = decryptKey(privateKey, polled.data.encryptedKey); } catch {
        return { ok: false, message: "Could not read the key Uncoil sent. Run the command again." };
      }
      const target = path.resolve(cwd, envFile);
      let note = "";
      try {
        const before = fs.existsSync(target) ? decodeEnvFile(fs.readFileSync(target)) : { text: "", encoding: "utf8" as const };
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, upsertEnv(before.text, { [KEY_NAME]: apiKey, [PROJECT_ID_NAME]: String(polled.data.projectId), [REGION_NAME]: region === "us" ? "us" : undefined }), { mode: 0o600, encoding: before.encoding });
      } catch (error) {
        // Windows also refuses this for a hidden file.
        return { ok: false, message: `Could not write ${(error as NodeJS.ErrnoException).path ?? target} (${(error as NodeJS.ErrnoException).code ?? error}). Check that the file is not read-only, hidden or open in another program, then run the command again.` };
      }
      try { if (ensureGitignored(path.dirname(target), envFile)) note = ` Added ${path.basename(envFile)} to .gitignore.`; } catch {
        note = ` Could not write .gitignore: add ${path.basename(envFile)} to it yourself before you commit, or the key goes into git.`;
      }
      const projectName = String(polled.data.projectName ?? "");
      const message = `Connected to project "${projectName}" (${region.toUpperCase()}). Key saved to ${envFile}.${note}`;
      say("connected", message, { projectId: String(polled.data.projectId), projectName, envFile });
      // ~/.uncoil/.env is the key file shared by the coding-agent plugins, which need no init() call.
      const forCodingAgent = path.basename(target) === ".env" && path.basename(path.dirname(target)) === ".uncoil";
      if (!options.json) out(forCodingAgent
        ? "Next: start a new session of your coding agent so its Uncoil plugin picks up the key. Plugin setup: https://www.uncoil.dev/connect.md"
        : "Next: call init() once at startup and run your agent, then run `npx \"@uncoil.dev/sdk\" doctor` to confirm its run arrived.");
      return { ok: true, message, projectId: String(polled.data.projectId), projectName, envFile };
    }
  }
  return { ok: false, message: "Timed out waiting for the browser. Run the command again with --no-browser and open the printed address yourself." };
}
