/**
 * Looks at a folder of nightly files in S3-compatible storage and says what is wrong with the newest one. It reads only
 * names, dates and sizes. No imports, so Convex can use it.
 */
export type StoredFile = { name: string; savedAt: number; size: number };
export type Storage = { endpoint: string; bucket: string; keyId: string; secret: string; folders: string[] };

const TIMEOUT_MS = 15_000;
/** The check runs in the early morning, so a file older than this is from the night before. */
const MAX_AGE_MS = 12 * 60 * 60 * 1000;
/** A backup of an empty database still holds its table names, and comes out far below this. */
const MIN_BYTES = 10_000;
/** Compared with the largest file still kept and not the last one, or a second empty night would look normal. */
const MIN_SHARE = 0.5;

/** Reads `https://<key id>:<secret>@<host>/<bucket>?folders=first/,second/`. Throws without repeating the value, which holds a secret. */
export function parseStorage(value: string): Storage {
  let url: URL;
  try { url = new URL(value.trim()); } catch { throw new Error("The storage address could not be read."); }
  const bucket = url.pathname.split("/").filter(Boolean);
  const folders = (url.searchParams.get("folders") ?? "").split(",").map((folder) => folder.trim()).filter(Boolean);
  if (!url.username || !url.password || bucket.length !== 1 || !folders.length) throw new Error("The storage address is missing a part.");
  return { endpoint: url.origin, bucket: bucket[0], keyId: decodeURIComponent(url.username), secret: decodeURIComponent(url.password), folders };
}

const encoder = new TextEncoder();
const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
const sha256 = async (text: string) => hex(await crypto.subtle.digest("SHA-256", encoder.encode(text)));
async function hmac(key: BufferSource, text: string) {
  const imported = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return crypto.subtle.sign("HMAC", imported, encoder.encode(text));
}
/** encodeURIComponent leaves these five alone, and the signature needs them encoded. */
const encode = (text: string) => encodeURIComponent(text).replace(/[!'()*]/g, (char) => `%${char.charCodeAt(0).toString(16).toUpperCase()}`);

/** One page of a listing, signed the way S3 asks for (Signature Version 4). */
async function listPage({ endpoint, bucket, keyId, secret }: Storage, folder: string, token: string | null, now: number) {
  const time = new Date(now).toISOString().replace(/[-:]|\.\d+/g, "");
  const day = time.slice(0, 8);
  const query = Object.entries({ ...(token ? { "continuation-token": token } : {}), "list-type": "2", prefix: folder })
    .map(([name, value]) => `${name}=${encode(value)}`).join("&");
  const emptyBody = await sha256("");
  const headers = { host: new URL(endpoint).host, "x-amz-content-sha256": emptyBody, "x-amz-date": time };
  const names = Object.keys(headers).join(";");
  const request = ["GET", `/${encode(bucket)}`, query, ...Object.entries(headers).map(([name, value]) => `${name}:${value}`), "", names, emptyBody].join("\n");
  const scope = `${day}/auto/s3/aws4_request`;
  let key: ArrayBuffer = await hmac(encoder.encode(`AWS4${secret}`), day);
  for (const part of ["auto", "s3", "aws4_request"]) key = await hmac(key, part);
  const signature = hex(await hmac(key, ["AWS4-HMAC-SHA256", time, scope, await sha256(request)].join("\n")));
  const response = await fetch(`${endpoint}/${encode(bucket)}?${query}`, {
    headers: { "x-amz-content-sha256": emptyBody, "x-amz-date": time, authorization: `AWS4-HMAC-SHA256 Credential=${keyId}/${scope}, SignedHeaders=${names}, Signature=${signature}` },
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!response.ok) throw new Error(`The storage answered ${response.status}.`);
  return response.text();
}

const tag = (xml: string, name: string) => xml.match(new RegExp(`<${name}>([^<]*)</${name}>`))?.[1] ?? "";

export async function listFiles(storage: Storage, folder: string, now = Date.now()): Promise<StoredFile[]> {
  const files: StoredFile[] = [];
  let token: string | null = null;
  do {
    const xml: string = await listPage(storage, folder, token, now);
    if (!xml.includes("<ListBucketResult")) throw new Error("The storage sent something other than a file list.");
    for (const [, entry] of xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)) {
      files.push({ name: tag(entry, "Key"), savedAt: Date.parse(tag(entry, "LastModified")), size: Number(tag(entry, "Size")) });
    }
    token = tag(xml, "IsTruncated") === "true" ? tag(xml, "NextContinuationToken") : null;
  } while (token);
  return files;
}

export const readableSize = (bytes: number) => bytes < 1_000_000 ? `${bytes.toLocaleString("en-US")} bytes` : `${(bytes / 1_000_000).toFixed(1)} MB`;

/** What is wrong with the newest file, or null when it is new and about as large as the others. */
export function backupProblem(files: StoredFile[], now = Date.now()): string | null {
  const newest = files.reduce<StoredFile | null>((best, file) => (!best || file.savedAt > best.savedAt ? file : best), null);
  if (!newest) return "There is no backup at all.";
  const hours = Math.round((now - newest.savedAt) / 3_600_000);
  // Written this way round so a date that could not be read counts as a problem.
  if (!(now - newest.savedAt <= MAX_AGE_MS)) return `There is no backup from last night. The newest one is ${Number.isFinite(hours) ? `${hours} hours old` : "of unknown age"}.`;
  if (!(newest.size >= MIN_BYTES)) return `Last night's backup is almost empty: ${readableSize(newest.size)}.`;
  const largest = Math.max(...files.map((file) => file.size));
  if (newest.size < largest * MIN_SHARE) return `Last night's backup is much smaller than before: ${readableSize(newest.size)}, and the largest one kept is ${readableSize(largest)}.`;
  return null;
}
