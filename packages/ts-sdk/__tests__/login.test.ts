import { constants, generateKeyPairSync, publicEncrypt } from "crypto";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { decryptKey, ensureGitignored, gitignoreCovers, loadUncoilEnv, runLogin, upsertEnv } from "../src/login";
import { runDoctor } from "../src/index";

const dirs: string[] = [];
function tmp() { const d = fs.mkdtempSync(path.join(os.tmpdir(), "uncoil-login-")); dirs.push(d); return d; }
afterEach(() => { vi.unstubAllGlobals(); for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); delete process.env.UNCOIL_PROJECT_ID; });

describe("env file helpers", () => {
  it("adds and replaces values and keeps other lines", () => {
    const first = upsertEnv("A=1\nUNCOIL_API_KEY=old\n", { UNCOIL_API_KEY: "new", UNCOIL_PROJECT_ID: "p1" });
    expect(first).toBe("A=1\nUNCOIL_API_KEY=new\nUNCOIL_PROJECT_ID=p1\n");
    expect(upsertEnv("", { X: "1" })).toBe("X=1\n");
    expect(upsertEnv("UNCOIL_REGION=us\nB=2\n", { UNCOIL_REGION: undefined })).toBe("B=2\n");
  });
  it("keeps CRLF line endings when updating an env file", () => {
    expect(upsertEnv("A=1\r\nUNCOIL_API_KEY=old\r\n", { UNCOIL_API_KEY: "new", UNCOIL_PROJECT_ID: "p1" })).toBe("A=1\r\nUNCOIL_API_KEY=new\r\nUNCOIL_PROJECT_ID=p1\r\n");
  });
  it("keeps every line of a file that ends its lines with a bare CR", () => {
    expect(upsertEnv("UNCOIL_API_KEY=old\rA=1\r", { UNCOIL_API_KEY: "new" })).toBe("UNCOIL_API_KEY=new\rA=1\r");
    const dir = tmp();
    fs.writeFileSync(path.join(dir, ".env"), upsertEnv("A=1\r", { UNCOIL_PROJECT_ID: "abc" }));
    loadUncoilEnv(dir);
    expect(process.env.UNCOIL_PROJECT_ID).toBe("abc");
  });
  it("recognises ignore rules", () => {
    expect(gitignoreCovers("node_modules\n.env.local\n", ".env.local")).toBe(true);
    expect(gitignoreCovers(".env*\n", ".env.local")).toBe(true);
    expect(gitignoreCovers("# .env.local\nnode_modules\n", ".env.local")).toBe(false);
    expect(gitignoreCovers("*.local\n", "secrets.txt")).toBe(false);
  });
  it("only touches .gitignore inside a git repo", () => {
    const plain = tmp();
    expect(ensureGitignored(plain, ".env.local")).toBe(false);
    expect(fs.existsSync(path.join(plain, ".gitignore"))).toBe(false);
    const repo = tmp(); fs.mkdirSync(path.join(repo, ".git")); fs.writeFileSync(path.join(repo, ".gitignore"), "dist");
    expect(ensureGitignored(repo, ".env.local")).toBe(true);
    expect(fs.readFileSync(path.join(repo, ".gitignore"), "utf8")).toBe("dist\n.env.local\n");
    expect(ensureGitignored(repo, ".env.local")).toBe(false);
  });
  it.each(["dist\r\n", "dist\r\n.env.local\r\n"])("rewrites a .gitignore made with PowerShell so git can read it", (before) => {
    const repo = tmp(); fs.mkdirSync(path.join(repo, ".git"));
    fs.writeFileSync(path.join(repo, ".gitignore"), Buffer.from(`\ufeff${before}`, "utf16le"));
    expect(ensureGitignored(repo, ".env.local")).toBe(true);
    expect(fs.readFileSync(path.join(repo, ".gitignore"), "utf8")).toBe("dist\r\n.env.local\r\n");
    expect(ensureGitignored(repo, ".env.local")).toBe(false);
  });
  it("loads only UNCOIL_ values and never overrides the environment", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, ".env.local"), 'OTHER=1\nUNCOIL_PROJECT_ID="abc"\nexport UNCOIL_REGION=us\n');
    process.env.UNCOIL_REGION = "eu";
    loadUncoilEnv(dir);
    expect(process.env.UNCOIL_PROJECT_ID).toBe("abc");
    expect(process.env.UNCOIL_REGION).toBe("eu");
    expect(process.env.OTHER).toBeUndefined();
    delete process.env.UNCOIL_REGION;
  });

  it("drops a trailing comment after a quoted value", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, ".env"), 'UNCOIL_PROJECT_ID="abc" # my project\nUNCOIL_REGION=\'eu\'  # europe\n');
    loadUncoilEnv(dir);
    expect(process.env.UNCOIL_PROJECT_ID).toBe("abc");
    expect(process.env.UNCOIL_REGION).toBe("eu");
    delete process.env.UNCOIL_REGION;
  });

  it("reads a file saved by PowerShell or Notepad", () => {
    const text = "UNCOIL_PROJECT_ID=abc\r\n";
    const utf16 = Buffer.from(`\ufeff${text}`, "utf16le");
    for (const bytes of [Buffer.from(`\ufeff${text}`), utf16, Buffer.from(utf16).swap16()]) {
      const dir = tmp();
      fs.writeFileSync(path.join(dir, ".env"), bytes);
      delete process.env.UNCOIL_PROJECT_ID;
      loadUncoilEnv(dir);
      expect(process.env.UNCOIL_PROJECT_ID).toBe("abc");
    }
  });

  it("prefers .env.local over .env, falls back to .env, and treats an empty environment value as unset", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, ".env.local"), "UNCOIL_PROJECT_ID=local\r\nUNCOIL_REGION=\r\n");
    fs.writeFileSync(path.join(dir, ".env"), "UNCOIL_PROJECT_ID=base\nUNCOIL_REGION=eu\nUNCOIL_HOST=https://h.example\n");
    process.env.UNCOIL_HOST = "";
    try {
      loadUncoilEnv(dir);
      expect(process.env.UNCOIL_PROJECT_ID).toBe("local");
      expect(process.env.UNCOIL_REGION).toBe("eu");
      expect(process.env.UNCOIL_HOST).toBe("https://h.example");
    } finally {
      delete process.env.UNCOIL_REGION;
      delete process.env.UNCOIL_HOST;
    }
  });

  it("keeps a hash that is not preceded by whitespace and spaces inside quotes", () => {
    const dir = tmp();
    fs.writeFileSync(path.join(dir, ".env"), 'UNCOIL_PROJECT_ID=ab#cd\nUNCOIL_REGION="e u" # note\n');
    try {
      loadUncoilEnv(dir);
      expect(process.env.UNCOIL_PROJECT_ID).toBe("ab#cd");
      expect(process.env.UNCOIL_REGION).toBe("e u");
    } finally {
      delete process.env.UNCOIL_REGION;
    }
  });

  it("does nothing when the env files are missing", () => {
    expect(() => loadUncoilEnv(tmp())).not.toThrow();
  });
});

describe("login flow", () => {
  function server(finalStatus: "approved" | "denied" | "expired") {
    const seen: string[] = [];
    let pollCount = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string, init?: any) => {
      const body = init?.body ? JSON.parse(init.body) : {};
      if (url.endsWith("/api/cli/login/start")) {
        seen.push("start");
        (server as any).publicKey = body.publicKey;
        return Response.json({ deviceCode: "d".repeat(43), userCode: "BCDF-GHJK", verificationUrl: "https://eu.cloud.uncoil.dev/cli/login?code=BCDF-GHJK", expiresAt: Date.now() + 600_000, interval: 2 });
      }
      pollCount++;
      if (pollCount < 2) return Response.json({ status: "pending" });
      if (finalStatus !== "approved") return Response.json({ status: finalStatus });
      const key = publicEncrypt({ key: Buffer.from((server as any).publicKey, "base64"), format: "der", type: "spki", padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from("uncoil_sk_live_eu_secretsecret"));
      return Response.json({ status: "approved", encryptedKey: key.toString("base64"), projectId: "proj123", projectName: "My agent" });
    }));
    return seen;
  }
  const run = (dir: string, extra: object = {}) => {
    const lines: string[] = [];
    const opened: string[] = [];
    return runLogin({ cwd: dir, out: (l) => lines.push(l), sleep: async () => undefined, open: (u) => opened.push(u), ...extra }).then((result) => ({ result, lines, opened }));
  };

  it("rewrites a PowerShell file as UTF-8, and keeps every other byte of a file in an unknown encoding", async () => {
    const saved = "UNCOIL_API_KEY=uncoil_sk_live_eu_secretsecret\n";
    const odd = Buffer.concat([Buffer.from("A=\u00e9t\u00e9 \u65e5\u672c\n"), Buffer.from("# x\u00e9 \u0092 \u0080 \u0085 end\n", "latin1")]);
    for (const [before, after] of [
      [Buffer.from("\ufeffUNCOIL_API_KEY=old\nA=\u00e9t\u00e9\n", "utf16le"), Buffer.from("A=\u00e9t\u00e9\n")],
      [Buffer.concat([Buffer.from("UNCOIL_API_KEY=old\n"), odd]), odd],
    ]) {
      server("approved");
      const dir = tmp();
      fs.writeFileSync(path.join(dir, ".env.local"), before);
      expect((await run(dir)).result.ok).toBe(true);
      expect(fs.readFileSync(path.join(dir, ".env.local"))).toEqual(Buffer.concat([Buffer.from(saved), after, Buffer.from("UNCOIL_PROJECT_ID=proj123\n")]));
    }
  });

  it("saves the key, project and ignore rule, and never prints the key", async () => {
    server("approved");
    const dir = tmp(); fs.mkdirSync(path.join(dir, ".git"));
    const { result, lines, opened } = await run(dir);
    expect(result.ok).toBe(true);
    expect(result.message).toBe('Connected to project "My agent" (EU). Key saved to .env.local. Added .env.local to .gitignore.');
    expect(fs.readFileSync(path.join(dir, ".env.local"), "utf8")).toBe("UNCOIL_API_KEY=uncoil_sk_live_eu_secretsecret\nUNCOIL_PROJECT_ID=proj123\n");
    expect(lines.join("\n")).not.toContain("secretsecret");
    expect(lines[0]).toContain("Open this page to sign in: https://eu.cloud.uncoil.dev/cli/login?code=BCDF-GHJK");
    expect(lines[0]).toContain("Code: BCDF-GHJK");
    expect(opened).toHaveLength(1);
  });
  it("prints the next step after connecting", async () => {
    server("approved");
    const { lines } = await run(tmp());
    expect(lines.at(-1)).toBe("Next: call init() once at startup and run your agent, then run `npx \"@uncoil.dev/sdk\" doctor` to confirm its run arrived.");
  });
  it("points coding agents at their plugin instead of init() when the key goes to ~/.uncoil/.env", async () => {
    server("approved");
    const home = tmp();
    const { lines } = await run(home, { envFile: path.join(home, ".uncoil", ".env") });
    expect(lines.at(-1)).toBe("Next: start a new session of your coding agent so its Uncoil plugin picks up the key. Plugin setup: https://www.uncoil.dev/connect.md");
  });
  it("does not open a browser with --no-browser", async () => {
    server("approved");
    const { opened } = await run(tmp(), { browser: false });
    expect(opened).toHaveLength(0);
  });
  it("reports cancelled and expired sign-ins without writing a file", async () => {
    for (const status of ["denied", "expired"] as const) {
      server(status);
      const dir = tmp();
      const { result } = await run(dir);
      expect(result.ok).toBe(false);
      expect(fs.existsSync(path.join(dir, ".env.local"))).toBe(false);
    }
  });
  it("says why the server cannot be reached, and names the setting for a company certificate", async () => {
    vi.stubEnv("HTTPS_PROXY", ""); vi.stubEnv("https_proxy", "");
    vi.stubGlobal("fetch", vi.fn(async () => { throw new Error("getaddrinfo ENOTFOUND"); }));
    const { result } = await run(tmp(), { region: "us" });
    expect(result.message).toBe("Could not reach https://us.cloud.uncoil.dev (getaddrinfo ENOTFOUND). Check your internet connection, firewall and the host setting.");
    vi.stubGlobal("fetch", vi.fn(async () => { throw Object.assign(new TypeError("fetch failed"), { cause: { code: "UNABLE_TO_GET_ISSUER_CERT_LOCALLY" } }); }));
    expect((await run(tmp())).result.message).toMatch(/UNABLE_TO_GET_ISSUER_CERT_LOCALLY.*NODE_USE_SYSTEM_CA=1/);
    expect((await run(tmp(), { host: "uncoil" })).result).toMatchObject({ ok: false, message: expect.stringContaining("not a valid web address") });
  });
  it("keeps the key and warns when .gitignore cannot be written", async () => {
    const dir = tmp(); fs.mkdirSync(path.join(dir, ".git")); fs.mkdirSync(path.join(dir, ".gitignore"));
    server("approved");
    const { result } = await run(dir);
    expect(result).toMatchObject({ ok: true, message: expect.stringContaining("Could not write .gitignore: add .env.local to it yourself") });
  });
  it("says which file it could not write instead of stopping with a stack trace", async () => {
    const dir = tmp(); fs.mkdirSync(path.join(dir, ".env.local")); // a folder refuses the write on every system
    server("approved");
    const { result } = await run(dir);
    expect(result.ok).toBe(false);
    expect(result.message).toMatch(/^Could not write .*read-only, hidden/);
  });
  it("suggests --no-browser when the browser sign-in times out", async () => {
    server("approved");
    const { result } = await run(tmp(), { now: () => Date.now() + 1_000_000 });
    expect(result.message).toBe("Timed out waiting for the browser. Run the command again with --no-browser and open the printed address yourself.");
  });
  it("waits for the Retry-After time when polling is rate limited", async () => {
    let polls = 0;
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/api/cli/login/start")) return Response.json({ deviceCode: "d".repeat(43), userCode: "BCDF-GHJK", verificationUrl: "https://eu.cloud.uncoil.dev/cli/login?code=BCDF-GHJK", expiresAt: Date.now() + 600_000, interval: 2 });
      polls++;
      if (polls === 1) return Response.json({ error: "Polling too fast" }, { status: 429, headers: { "Retry-After": "10" } });
      return Response.json({ status: "denied" });
    }));
    const waits: number[] = [];
    await run(tmp(), { sleep: async (ms: number) => { waits.push(ms); } });
    expect(waits).toEqual([2000, 10_000]);
  });
  it("rides out a brief server error and reports a lasting one instead of calling the code expired", async () => {
    const replies = [503, 200, ...Array(5).fill(500)];
    vi.stubGlobal("fetch", vi.fn(async (url: string) => {
      if (url.endsWith("/api/cli/login/start")) return Response.json({ deviceCode: "d".repeat(43), userCode: "BCDF-GHJK", verificationUrl: "https://eu.cloud.uncoil.dev/cli/login?code=BCDF-GHJK", expiresAt: Date.now() + 600_000, interval: 2 });
      const code = replies.shift() ?? 500;
      return code === 200 ? Response.json({ status: "pending" }) : Response.json({ error: "Uncoil could not check the sign-in right now." }, { status: code });
    }));
    const dir = tmp();
    const { result } = await run(dir);
    expect(result.ok).toBe(false);
    expect(result.message).toBe("Uncoil had a problem on its side (HTTP 500: Uncoil could not check the sign-in right now.). Nothing was saved. Run the command again in a few minutes; if it keeps failing, contact support with this message.");
    expect(replies).toHaveLength(0);
    expect(fs.existsSync(path.join(dir, ".env.local"))).toBe(false);
  });
  it("prints JSON events with --json", async () => {
    server("approved");
    const { lines } = await run(tmp(), { json: true });
    expect(JSON.parse(lines[0])).toMatchObject({ event: "waiting", code: "BCDF-GHJK" });
    expect(JSON.parse(lines[1])).toMatchObject({ event: "connected", projectId: "proj123" });
    expect(lines).toHaveLength(2);
  });
  it("decrypts only with the matching private key", () => {
    const a = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const b = generateKeyPairSync("rsa", { modulusLength: 2048 });
    const sealed = publicEncrypt({ key: a.publicKey, padding: constants.RSA_PKCS1_OAEP_PADDING, oaepHash: "sha256" }, Buffer.from("k")).toString("base64");
    expect(decryptKey(a.privateKey, sealed)).toBe("k");
    expect(() => decryptKey(b.privateKey, sealed)).toThrow();
  });
});

describe("doctor project check", () => {
  const KEY = "uncoil_sk_live_eu_abcdefghijklmnop";
  function stub(projectId: string) {
    vi.stubGlobal("fetch", vi.fn(async (url: string) => url.includes("/api/sdk/whoami?") ? Response.json({ projectId, projectName: "My agent" }) : url.endsWith("/api/ingest") ? new Response("{}", { status: 202 }) : new Response("<html>")));
  }
  it("says where traces will land", async () => {
    stub("proj123");
    const report = await runDoctor({ apiKey: KEY, send: false });
    expect(report.checks.find((c) => c.id === "project")).toMatchObject({ status: "ok", message: "Traces will land in: My agent" });
  });
  it("fails when the saved project id belongs to another project", async () => {
    stub("proj123");
    process.env.UNCOIL_PROJECT_ID = "other";
    const report = await runDoctor({ apiKey: KEY });
    expect(report.ok).toBe(false);
    expect(report.checks.at(-1)?.id).toBe("project");
  });
});
