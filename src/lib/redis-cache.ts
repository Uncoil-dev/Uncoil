import { createClient } from "redis";

type CacheMeta = {
  source?: string;
  cacheStatus?: string;
  reason?: string | null;
  updatedAt?: number | null;
  ageMs?: number | null;
};

type CachedPayload = {
  meta?: CacheMeta;
};

const DEFAULT_STALE_TTL_SECONDS = 24 * 60 * 60;

function buildRedisClient(url: string) {
  return createClient({
    url,
    // Keep the RESP2 protocol used before client 6, which made RESP3 the default.
    RESP: 2,
    socket: {
      // Fail fast instead of burning the whole serverless function budget on a
      // connect that will never complete.
      connectTimeout: 5_000,
      reconnectStrategy: (retries) => (retries >= 1 ? false : 100),
    },
  });
}

declare global {
  var __uncoilRedisClient:
    | ReturnType<typeof buildRedisClient>
    | undefined;
  var __uncoilRedisConnectPromise: Promise<unknown> | undefined;
}

function getRedisClient() {
  const url = process.env.REDIS_URL;
  if (!url) return null;

  if (!globalThis.__uncoilRedisClient) {
    const client = buildRedisClient(url);
    client.on("error", (error) => {
      console.error("Redis cache error:", error);
    });
    globalThis.__uncoilRedisClient = client;
  }

  return globalThis.__uncoilRedisClient;
}

async function connectRedis() {
  const client = getRedisClient();
  if (!client) return null;

  if (!client.isOpen) {
    // Share only an in-flight connect. Caching the settled promise would (a) pin a
    // rejection on globalThis so every later call rethrows it even after Redis
    // recovers, and (b) resolve instantly after an idle disconnect without actually
    // reconnecting, leaving commands to run against a closed client.
    globalThis.__uncoilRedisConnectPromise ??= client
      .connect()
      .finally(() => {
        globalThis.__uncoilRedisConnectPromise = undefined;
      });
    await globalThis.__uncoilRedisConnectPromise;
  }

  return client;
}

const HEALTH_TIMEOUT_MS = 4_000;

/** Connect and ping inside one time budget, so a hanging connect cannot outlast it. */
export async function checkRedisHealth() {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => reject(new Error("Redis health check timed out")), HEALTH_TIMEOUT_MS);
  });
  try {
    const response = await Promise.race([
      (async () => {
        const client = await connectRedis();
        if (!client) throw new Error("REDIS_URL is not set");
        return client.ping();
      })(),
      timeout,
    ]);
    if (response !== "PONG") throw new Error("Redis did not return PONG");
  } finally {
    clearTimeout(timer);
  }
}

export async function consumeRateLimit(
  key: string,
  amount: number,
  limit: number,
  windowSeconds: number,
) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const normalizedAmount = Math.max(1, Math.floor(amount));
  const normalizedLimit = Math.max(1, Math.floor(limit));
  const normalizedWindow = Math.max(1, Math.floor(windowSeconds));
  const current = Number(await client.eval(
    `local current = redis.call('INCRBY', KEYS[1], ARGV[1])
     if current == tonumber(ARGV[1]) then redis.call('EXPIRE', KEYS[1], ARGV[2]) end
     return current`,
    { keys: [key], arguments: [String(normalizedAmount), String(normalizedWindow)] },
  ));
  const ttl = await client.ttl(key);
  return {
    allowed: current <= normalizedLimit,
    used: current,
    remaining: Math.max(0, normalizedLimit - current),
    retryAfterSeconds: Math.max(1, ttl),
  };
}

/**
 * Reserves `amount` against a hard allowance, only when it fits: the check and the increment are one atomic Redis step, so a refused
 * request never changes the count and concurrent requests can never push it past `limit`. Use it for quotas (plan usage), where a
 * refusal must cost nothing; `consumeRateLimit` keeps counting every attempt, which is what abuse limits want.
 * The window starts at the first reservation. Throws when Redis is unavailable (callers decide whether to fail open).
 */
export const RESERVE_QUOTA_SCRIPT = `local current = tonumber(redis.call('GET', KEYS[1]) or '0')
     local amount = tonumber(ARGV[1])
     if current + amount > tonumber(ARGV[2]) then return {0, current} end
     local total = redis.call('INCRBY', KEYS[1], amount)
     if redis.call('TTL', KEYS[1]) < 0 then redis.call('EXPIRE', KEYS[1], ARGV[3]) end
     return {1, total}`;

export async function reserveQuota(key: string, amount: number, limit: number, windowSeconds: number) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const normalizedAmount = Math.max(1, Math.floor(amount));
  const normalizedLimit = Math.max(1, Math.floor(limit));
  const normalizedWindow = Math.max(1, Math.floor(windowSeconds));
  const [granted, used] = (await client.eval(RESERVE_QUOTA_SCRIPT, {
    keys: [key],
    arguments: [String(normalizedAmount), String(normalizedLimit), String(normalizedWindow)],
  })) as [number, number];
  return { allowed: Number(granted) === 1, used: Number(used), remaining: Math.max(0, normalizedLimit - Number(used)) };
}

/**
 * Per-minute limit for a request that carries many items at once, on the same counter as `consumeRateLimit`. A batch that starts
 * while there is room is let in whole, also when it is bigger than the limit: exporters drop a batch they cannot send within
 * seconds, so refusing it would lose it. What goes over the limit is paid back: the window stays full for as much longer as the
 * extra items need at the normal rate, so the average never passes the limit. A refused batch changes nothing.
 */
export async function consumeBatchLimit(key: string, amount: number, limit: number, windowSeconds: number) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const normalizedAmount = Math.max(1, Math.floor(amount));
  const normalizedLimit = Math.max(1, Math.floor(limit));
  const normalizedWindow = Math.max(1, Math.floor(windowSeconds));
  const [granted, used, leftMs] = (await client.eval(
    `local current = tonumber(redis.call('GET', KEYS[1]) or '0')
     local limit = tonumber(ARGV[2])
     local window = tonumber(ARGV[3])
     local left = redis.call('PTTL', KEYS[1])
     if current >= limit and left >= 0 then return {0, current, left} end
     local total = redis.call('INCRBY', KEYS[1], ARGV[1])
     if left < 0 or total > limit then
       left = (left < 0 and window or left) + math.ceil(math.max(0, total - limit) * window / limit)
       redis.call('PEXPIRE', KEYS[1], left)
     end
     return {1, total, left}`,
    { keys: [key], arguments: [String(normalizedAmount), String(normalizedLimit), String(normalizedWindow * 1_000)] },
  )) as [number, number, number];
  return {
    allowed: Number(granted) === 1,
    remaining: Math.max(0, normalizedLimit - Number(used)),
    retryAfterSeconds: Math.max(1, Math.ceil(Number(leftMs) / 1_000)),
  };
}

/** Gives back part of a count taken by `consumeRateLimit` or `consumeBatchLimit`, never below zero. A missing key (expired window) is left alone. */
export async function returnRateLimit(key: string, amount: number) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  await client.eval(
    `if redis.call('EXISTS', KEYS[1]) == 1 then
       local n = redis.call('DECRBY', KEYS[1], ARGV[1])
       if n < 0 then redis.call('INCRBY', KEYS[1], -n) end
     end`,
    { keys: [key], arguments: [String(Math.max(0, Math.floor(amount)))] },
  );
}

const SHARE_RUN_COST_SCRIPT = `local function answer(value)
       redis.call('EXPIRE', KEYS[1], ARGV[4])
       return value
     end
     if ARGV[1] == 'total' then
       local known = redis.call('HGET', KEYS[1], 'rest')
       if known then return answer(known) end
       local rest = tonumber(ARGV[3])
       local fields = redis.call('HGETALL', KEYS[1])
       for i = 1, #fields, 2 do
         if string.sub(fields[i], 1, 5) == 'step:' then rest = rest - tonumber(fields[i + 1]) end
       end
       local left = string.format('%.12f', math.max(0, rest))
       redis.call('HSET', KEYS[1], 'rest', left, 'end', ARGV[6])
       return answer(left)
     end
     local counted = redis.call('HGET', KEYS[1], 'step:' .. ARGV[2])
     if counted then return answer(redis.call('HGET', KEYS[1], 'at:' .. ARGV[2]) == ARGV[5] and counted or '0') end
     local ended = redis.call('HGET', KEYS[1], 'end')
     if ended and tonumber(ARGV[6]) <= tonumber(ended) then return answer('0') end
     redis.call('HSET', KEYS[1], 'step:' .. ARGV[2], ARGV[3], 'at:' .. ARGV[2], ARGV[5])
     return answer(ARGV[3])`;

/** Start times and durations arrive cut to whole milliseconds, so a call inside a total can look this much later than its end. */
const RUN_END_SLACK_MS = 5;

/**
 * The cost to store for a span of a run whose steps arrive priced before the run reports a total that includes them.
 * A step keeps its cost, and the total becomes what the steps have not counted yet, never below zero. A step that arrives
 * after the total costs 0, unless it started after the total was reported (`latencyMs` past its `at`): a chat that goes on
 * after its first answer is not in that total. One atomic Redis step, and a repeated span gets the same answer.
 * An id used again with another start time (`at`) is the same model call reported in parts, so only its first part costs. Throws without Redis.
 */
export async function shareRunCost(key: string, span: { id: string; costUsd: number; isTotal: boolean; at?: string; latencyMs?: number }, ttlSeconds: number) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const startedAt = Date.parse(span.at ?? "") || 0;
  return Number(await client.eval(SHARE_RUN_COST_SCRIPT, {
    keys: [key],
    arguments: [span.isTotal ? "total" : "step", span.id, String(span.costUsd), String(Math.max(1, Math.floor(ttlSeconds))), span.at ?? "", String(span.isTotal ? startedAt + (span.latencyMs ?? 0) + RUN_END_SLACK_MS : startedAt)],
  }));
}

export async function peekRateLimit(key: string, limit: number) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const normalizedLimit = Math.max(1, Math.floor(limit));
  const [rawCurrent, ttl] = await Promise.all([client.get(key), client.ttl(key)]);
  const current = Number(rawCurrent ?? 0);
  return {
    used: current,
    limit: normalizedLimit,
    remaining: Math.max(0, normalizedLimit - current),
    resetSeconds: Math.max(0, ttl),
  };
}

export async function getJsonCache<T extends CachedPayload>(
  key: string,
): Promise<T | null> {
  try {
    const client = await connectRedis();
    if (!client) return null;

    const raw = await client.get(key);
    if (!raw) return null;

    const parsed = JSON.parse(raw) as T;
    const updatedAt = parsed.meta?.updatedAt;
    return {
      ...parsed,
      meta: {
        ...parsed.meta,
        source: "cache",
        ageMs: typeof updatedAt === "number" ? Date.now() - updatedAt : null,
      },
    };
  } catch (error) {
    console.error("Failed to read Redis cache:", error);
    return null;
  }
}

export async function setJsonCache<T extends CachedPayload>(
  key: string,
  value: T,
  ttlSeconds = DEFAULT_STALE_TTL_SECONDS,
) {
  try {
    const client = await connectRedis();
    if (!client) return;

    await client.set(key, JSON.stringify(value), { EX: ttlSeconds });
  } catch (error) {
    console.error("Failed to write Redis cache:", error);
  }
}

export function isFreshCache(
  payload: CachedPayload | null,
  ttlMs: number,
) {
  const updatedAt = payload?.meta?.updatedAt;
  return typeof updatedAt === "number" && Date.now() - updatedAt <= ttlMs;
}

export function withCacheReason<T extends CachedPayload>(
  payload: T,
  reason: string | null,
  cacheStatus: "fresh" | "stale",
): T {
  return {
    ...payload,
    meta: {
      ...payload.meta,
      source: "cache",
      cacheStatus,
      reason,
      ageMs:
        typeof payload.meta?.updatedAt === "number"
          ? Date.now() - payload.meta.updatedAt
          : null,
    },
  };
}

/** Reads many plain string values at once; missing keys (or no Redis) come back as null. */
export async function getStrings(keys: string[]): Promise<Array<string | null>> {
  if (!keys.length) return [];
  try {
    const client = await connectRedis();
    if (!client) return keys.map(() => null);
    return (await client.mGet(keys)).map((value) => (typeof value === "string" ? value : null));
  } catch (error) {
    console.error("Failed to read Redis cache:", error);
    return keys.map(() => null);
  }
}

/** Writes many plain string values with one expiry; a failure only skips the cache. */
export async function setStrings(entries: Array<[string, string]>, ttlSeconds: number) {
  if (!entries.length) return;
  try {
    const client = await connectRedis();
    if (!client) return;
    const multi = client.multi();
    for (const [key, value] of entries) multi.set(key, value, { EX: ttlSeconds });
    await multi.exec();
  } catch (error) {
    console.error("Failed to write Redis cache:", error);
  }
}

/** Removes keys for good. Throws when Redis is configured but cannot be reached, so a deletion is never reported as done while a copy is left. */
export async function deleteKeys(keys: string[]) {
  const client = await connectRedis();
  if (!client) return;
  for (let i = 0; i < keys.length; i += 500) await client.del(keys.slice(i, i + 500));
}

/** Writes `value` only when `key` is not set yet, with no expiry; returns the value now stored, or null without Redis. */
export async function setStringOnce(key: string, value: string): Promise<string | null> {
  try {
    const client = await connectRedis();
    if (!client) return null;
    await client.set(key, value, { NX: true });
    const stored = await client.get(key);
    return typeof stored === "string" ? stored : null;
  } catch (error) {
    console.error("Failed to write Redis cache:", error);
    return null;
  }
}

/** Sets `key` only if it is not set yet. True when this call claimed it, false when it was already there. Throws without Redis. */
export async function claimOnce(key: string, ttlSeconds: number, value = "1"): Promise<boolean> {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  return (await client.set(key, value, { NX: true, EX: Math.max(1, Math.floor(ttlSeconds)) })) === "OK";
}

/** Sets a key claimed by `claimOnce` to "1" with a new expiry. False when the key was gone or stayed as it was; a failure is only logged. */
export async function extendClaim(key: string, ttlSeconds: number): Promise<boolean> {
  try {
    const client = await connectRedis();
    return client ? (await client.set(key, "1", { XX: true, EX: Math.max(1, Math.floor(ttlSeconds)) })) === "OK" : false;
  } catch (error) {
    console.error("Failed to extend Redis claim:", error);
    return false;
  }
}

const UPDATE_ATTEMPTS = 20;
/** The last update of each key in this process. */
const updating = new Map<string, Promise<void>>();

/**
 * Replaces a string value with what `change` makes of it, in one step: when another request wrote the key in between,
 * `change` runs again on the new value. Updates of one key from this process wait for each other, so only other
 * servers can get in between. Throws without Redis, or when the key stays contended.
 */
export async function updateString(key: string, ttlSeconds: number, change: (current: string | null) => string) {
  // Connecting comes before the queue, so requests don't time out one after another when Redis is down.
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const previous = updating.get(key);
  const update = (async () => {
    await previous?.catch(() => undefined);
    await compareAndSet(client, key, ttlSeconds, change);
  })();
  updating.set(key, update);
  try {
    await update;
  } finally {
    if (updating.get(key) === update) updating.delete(key);
  }
}

async function compareAndSet(client: NonNullable<Awaited<ReturnType<typeof connectRedis>>>, key: string, ttlSeconds: number, change: (current: string | null) => string) {
  for (let attempt = 0; attempt < UPDATE_ATTEMPTS; attempt++) {
    const current = await client.get(key);
    const replaced = await client.eval(
      `if (redis.call('GET', KEYS[1]) or '') ~= ARGV[1] then return 0 end
       redis.call('SET', KEYS[1], ARGV[2], 'EX', ARGV[3])
       return 1`,
      { keys: [key], arguments: [current ?? "", change(current), String(Math.max(1, Math.floor(ttlSeconds)))] },
    );
    if (Number(replaced) === 1) return;
    await new Promise((resolve) => setTimeout(resolve, Math.random() * 10));
  }
  throw new Error("Redis key stayed contended");
}

/** Drops a key set by `claimOnce`; a failure is only logged. */
export async function releaseClaim(key: string) {
  try {
    const client = await connectRedis();
    if (client) await client.del(key);
  } catch (error) {
    console.error("Failed to release Redis claim:", error);
  }
}

export type CrashDigestEntry = { fingerprint: string; source: string; route: string; message: string; stack: string; digest: string; count: number; firstSeen: number; lastSeen: number };

const CRASH_DIGEST_KEY = "crash:digest:pending";
const CRASH_DIGEST_MAX_ENTRIES = 200;

/** Adds an error to the pending digest. A repeat of a known fingerprint adds to its count and moves its last seen time. */
export async function addCrashDigestEntry(entry: CrashDigestEntry) {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  await client.eval(
    `local cur = redis.call('HGET', KEYS[1], ARGV[1])
     if cur then
       local o = cjson.decode(cur)
       local n = cjson.decode(ARGV[2])
       o.count = o.count + n.count
       if n.firstSeen < o.firstSeen then o.firstSeen = n.firstSeen end
       if n.lastSeen > o.lastSeen then o.lastSeen = n.lastSeen end
       redis.call('HSET', KEYS[1], ARGV[1], cjson.encode(o))
     elseif redis.call('HLEN', KEYS[1]) < tonumber(ARGV[3]) then
       redis.call('HSET', KEYS[1], ARGV[1], ARGV[2])
     end
     redis.call('EXPIRE', KEYS[1], 259200)
     return 1`,
    { keys: [CRASH_DIGEST_KEY], arguments: [entry.fingerprint, JSON.stringify(entry), String(CRASH_DIGEST_MAX_ENTRIES)] },
  );
}

/** Takes every pending digest entry and clears the list in one step, so an error is mailed once. */
export async function takeCrashDigestEntries(): Promise<CrashDigestEntry[]> {
  const client = await connectRedis();
  if (!client) throw new Error("REDIS_URL is not set");
  const taking = `${CRASH_DIGEST_KEY}:taking:${Date.now()}`;
  try {
    await client.rename(CRASH_DIGEST_KEY, taking);
  } catch {
    return [];
  }
  const all = await client.hGetAll(taking);
  await client.del(taking);
  return Object.values(all).flatMap((raw) => {
    try { return [JSON.parse(raw) as CrashDigestEntry]; } catch { return []; }
  });
}

const HELD_PROJECTS_KEY = "held-spans";
const heldKey = (projectId: string) => `held-spans:${projectId}`;
/** More than this many held for one project means they are not being taken out. */
const MAX_HELD = 1_000;

/**
 * Adds items to the project's waiting list, all or none. Returns how many wait now, or 0 when the list is full or there is no Redis.
 * HELD_PROJECTS_KEY holds since when each project has had something waiting.
 */
export async function pushHeld(projectId: string, items: string[]): Promise<number> {
  const client = await connectRedis();
  if (!client) return 0;
  return Number(await client.eval(
    `if redis.call('LLEN', KEYS[1]) + #ARGV - 2 > ${MAX_HELD} then return 0 end
     for i = 3, #ARGV do redis.call('RPUSH', KEYS[1], ARGV[i]) end
     redis.call('ZADD', KEYS[2], 'NX', ARGV[2], ARGV[1])
     return redis.call('LLEN', KEYS[1])`,
    { keys: [heldKey(projectId), HELD_PROJECTS_KEY], arguments: [projectId, String(Date.now()), ...items] },
  ));
}

/** The items that have waited longest. They stay on the list until `removeHeld`. */
export async function readHeld(projectId: string, count: number): Promise<string[]> {
  const client = await connectRedis();
  return client ? (await client.lRange(heldKey(projectId), 0, count - 1)).map(String) : [];
}

/** Takes these items off the list. By value, so a second server that handled the same ones removes nothing else. */
export async function removeHeld(projectId: string, items: string[]) {
  const client = await connectRedis();
  await client?.eval(
    `for i = 3, #ARGV do redis.call('LREM', KEYS[1], 1, ARGV[i]) end
     if redis.call('LLEN', KEYS[1]) == 0 then redis.call('ZREM', KEYS[2], ARGV[1])
     else redis.call('ZADD', KEYS[2], ARGV[2], ARGV[1]) end`,
    { keys: [heldKey(projectId), HELD_PROJECTS_KEY], arguments: [projectId, String(Date.now()), ...items] },
  );
}

/** Projects that have had something waiting since before `before`. */
export async function heldProjects(before: number): Promise<string[]> {
  const client = await connectRedis();
  return client ? (await client.zRangeByScore(HELD_PROJECTS_KEY, 0, before)).map(String) : [];
}
