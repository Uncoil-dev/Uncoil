import { convexTest } from "convex-test";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";
const modules = import.meta.glob("./**/*.ts");

const NOW = Date.parse("2027-01-10T05:00:00Z");
type File = [day: string, size: number];
let folders: Record<string, File[] | number>;
let mailWorks = true;
let mails: { subject: string; text: string }[] = [];

const nights = (size: number) => ["07", "08", "09", "10"].map((day): File => [day, size]);
const list = (folder: string, files: File[]) => `<ListBucketResult><IsTruncated>false</IsTruncated>${files.map(([day, size]) =>
  `<Contents><Key>${folder}${day}.gz</Key><LastModified>2027-01-${day}T02:30:05.000Z</LastModified><Size>${size}</Size></Contents>`).join("")}</ListBucketResult>`;

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["setTimeout", "Date"], now: NOW });
  vi.stubEnv("RESEND_API_KEY", "test-key");
  vi.stubEnv("BREVO_API_KEY", "");
  vi.stubEnv("UNCOIL_ABUSE_ALERT_EMAIL", "ops@example.com");
  vi.stubEnv("BACKUP_WATCH_STORAGE", "https://id:hidden-secret@storage.example/bucket?folders=runs/,accounts/");
  vi.spyOn(console, "error").mockImplementation(() => {});
  [folders, mailWorks, mails] = [{ "runs/": nights(3_000_000), "accounts/": nights(900_000) }, true, []];
  vi.stubGlobal("fetch", vi.fn(async (address: string, init?: RequestInit) => {
    const url = new URL(address);
    if (url.hostname === "storage.example") {
      const folder = url.searchParams.get("prefix")!;
      const files = folders[folder];
      return typeof files === "number" ? new Response("", { status: files }) : new Response(list(folder, files));
    }
    if (!mailWorks) return new Response("{}", { status: 500 });
    mails.push(JSON.parse(String(init?.body)));
    return new Response("{}");
  }));
});
afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });

const check = (args = {}) => convexTest(schema, modules).action(internal.backupWatch.check, args);

test("good backups send nothing, unless a report is asked for", async () => {
  await check();
  expect(mails).toEqual([]);
  await check({ report: true });
  expect(mails.map((mail) => mail.subject)).toEqual(["Backups are fine"]);
});

test.each<[string, File[] | number, string]>([
  ["the job did not run last night", nights(900_000).slice(0, -1), "no backup from last night. The newest one is 26 hours old"],
  ["the job never ran", [], "no backup at all"],
  ["the backup is empty", [...nights(900_000).slice(0, -1), ["10", 1_404]], "almost empty: 1,404 bytes"],
  ["every kept backup is empty", nights(1_404), "almost empty"],
  ["the backup shrank", [...nights(900_000).slice(0, -1), ["10", 300_000]], "much smaller than before"],
  ["the second small night in a row", [["08", 900_000], ["09", 300_000], ["10", 300_000]], "much smaller than before"],
  ["the key is refused", 403, "could not be checked. The storage answered 403."],
])("emails when %s", async (_name, files, words) => {
  folders["accounts/"] = files;
  await check();
  expect(mails).toHaveLength(1);
  expect(mails[0].subject).toBe("Last night's backup needs a look");
  expect(mails[0].text).toContain(`accounts/: `);
  expect(mails[0].text).toContain(words);
  expect(mails[0].text).toContain("runs/: fine");
});

test("a setting that can't be read is reported without the secret", async () => {
  vi.stubEnv("BACKUP_WATCH_STORAGE", "https://id:hidden-secret@storage.example/?folders=runs/");
  await check();
  expect(mails[0].text).toContain("could not be checked");
  expect(JSON.stringify(mails)).not.toContain("hidden-secret");
});

test("a failed email is tried again an hour later", async () => {
  const t = convexTest(schema, modules);
  folders["accounts/"] = [];
  mailWorks = false;
  await t.action(internal.backupWatch.check, {});
  mailWorks = true;
  await vi.advanceTimersByTimeAsync(3_601_000);
  await t.finishInProgressScheduledFunctions();
  expect(mails).toHaveLength(1);
});

test("does nothing when it is not set up", async () => {
  vi.stubEnv("BACKUP_WATCH_STORAGE", "");
  await check();
  expect(fetch).not.toHaveBeenCalled();
});
