// football-data.org client: URL-keyed cache, in-flight coalescing, a rate-limit queue and stale fallback.
// The free key allows 10 requests per minute, so every upstream call goes through here.

export const BASE = "https://api.football-data.org/v4";

/** How long each kind of resource stays fresh. */
export const TTL = {
  live: 60_000, // today's / in-play matches
  season: 5 * 60_000, // a competition's full fixture list (live scores are overlaid from `live`)
  standings: 10 * 60_000,
  scorers: 10 * 60_000,
  teams: 24 * 3600_000,
  h2h: 24 * 3600_000,
} as const;

export interface Fetched<T = unknown> {
  data: T;
  /** when this copy came from football-data.org (ms) */
  fetchedAt: number;
  /** true when a newer copy was due but couldn't be fetched (quota, error, slow) */
  stale: boolean;
}

export type Priority = "user" | "warm";

interface Options {
  token: string;
  fetchImpl?: typeof fetch;
  now?: () => number;
  /** requests allowed per window */
  limit?: number;
  windowMs?: number;
  /** calls of each window that pre-warming may use; the rest is kept for fans' requests */
  warmShare?: number;
  /** how long a request with a stale copy waits for a fresh one before the stale copy is served */
  staleAfterMs?: number;
  /** how long a request with no copy at all waits before it fails fast ("busy"); the fetch keeps going */
  maxWaitMs?: number;
  maxEntries?: number;
}

export class UpstreamError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

export function createUpstream(opts: Options) {
  const fetchImpl = opts.fetchImpl ?? fetch;
  const now = opts.now ?? Date.now;
  const limit = opts.limit ?? 10;
  const windowMs = opts.windowMs ?? 60_000;
  const staleAfterMs = opts.staleAfterMs ?? 2500;
  const maxWaitMs = opts.maxWaitMs ?? 8000;
  const maxEntries = opts.maxEntries ?? 500;
  const warmLimit = Math.max(1, Math.floor(limit * (opts.warmShare ?? 0.5)));

  const cache = new Map<string, { data: unknown; fetchedAt: number }>();
  const inflight = new Map<string, Promise<Fetched>>();
  // Sliding window: start times of the upstream calls in the last windowMs. A plain token bucket
  // can let 2x the limit through around a refill; this can't exceed `limit` in any window.
  const stamps: number[] = [];
  const queue: { pri: Priority; path: string; run: () => void }[] = [];
  let blockedUntil = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let calls = 0;

  function pump() {
    while (queue.length) {
      const t = now();
      while (stamps.length && stamps[0] <= t - windowMs) stamps.shift();
      // User requests always sit ahead of warm ones, so a warm job at the head means no fan is waiting;
      // it still may only use part of the window, so a fan arriving next finds calls left.
      const cap = queue[0].pri === "warm" ? warmLimit : limit;
      const full = stamps.length >= cap ? stamps[stamps.length - cap] + windowMs - t : 0;
      const wait = Math.max(blockedUntil - t, full);
      if (wait > 0) {
        if (!timer)
          timer = setTimeout(() => {
            timer = null;
            pump();
          }, wait);
        return;
      }
      stamps.push(t);
      queue.shift()!.run();
    }
  }

  /** Queue a job; user requests go ahead of pre-warming. */
  function enqueue(item: (typeof queue)[number]) {
    const at = item.pri === "user" ? queue.findIndex((q) => q.pri === "warm") : -1;
    if (at === -1) queue.push(item);
    else queue.splice(at, 0, item);
    pump();
  }

  function schedule<T>(pri: Priority, path: string, job: () => Promise<T>): Promise<T> {
    return new Promise<T>((resolve, reject) => enqueue({ pri, path, run: () => void job().then(resolve, reject) }));
  }

  async function fetchFresh(path: string): Promise<Fetched> {
    calls++;
    const res = await fetchImpl(BASE + path, { headers: { "X-Auth-Token": opts.token } });
    if (res.status === 429) {
      // Out of quota (maybe shared with another client of the key): stop calling until the reset.
      const reset = Number(res.headers.get("X-RequestCounter-Reset")) || 60;
      blockedUntil = now() + reset * 1000;
      throw new UpstreamError("football-data.org rate limit", 429);
    }
    if (!res.ok) throw new UpstreamError(`football-data.org ${res.status} for ${path.split("?")[0]}`, res.status);
    const data = await res.json();
    const entry = { data, fetchedAt: now() };
    cache.delete(path);
    cache.set(path, entry);
    if (cache.size > maxEntries) cache.delete(cache.keys().next().value!);
    return { ...entry, stale: false };
  }

  function start(path: string, pri: Priority): Promise<Fetched> {
    let p = inflight.get(path);
    if (!p) {
      p = schedule(pri, path, () => fetchFresh(path)).finally(() => inflight.delete(path));
      inflight.set(path, p);
    } else if (pri === "user") {
      // A fan now waits on a queued warm-up of the same URL: it becomes a fan request.
      const i = queue.findIndex((q) => q.path === path && q.pri === "warm");
      if (i !== -1) enqueue({ ...queue.splice(i, 1)[0], pri: "user" });
    }
    return p;
  }

  /** A resource, fresh if possible. With an older copy in hand, never waits more than staleAfterMs. */
  async function get<T = unknown>(path: string, ttl: number, pri: Priority = "user"): Promise<Fetched<T>> {
    const hit = cache.get(path);
    if (hit && now() - hit.fetchedAt < ttl) return { ...(hit as { data: T; fetchedAt: number }), stale: false };
    const fresh = start(path, pri);
    fresh.catch(() => {}); // keeps fetching in the background
    let t: ReturnType<typeof setTimeout> | undefined;
    if (!hit) {
      // Nothing to show yet: fail fast rather than hold the request past a serverless timeout; the
      // fetch goes on and fills the cache for the retry.
      if (pri === "warm" || !Number.isFinite(maxWaitMs)) return fresh as Promise<Fetched<T>>;
      const busy = new Promise<never>((_, rej) => (t = setTimeout(() => rej(new UpstreamError("football-data.org is busy", 429)), maxWaitMs)));
      try {
        return await Promise.race([fresh as Promise<Fetched<T>>, busy]);
      } finally {
        clearTimeout(t);
      }
    }
    const stale = { ...(hit as { data: T; fetchedAt: number }), stale: true };
    const timeout = new Promise<Fetched<T>>((r) => (t = setTimeout(() => r(stale), staleAfterMs)));
    try {
      return await Promise.race([fresh as Promise<Fetched<T>>, timeout]);
    } catch {
      return stale;
    } finally {
      clearTimeout(t);
    }
  }

  return {
    get,
    /** for tests and the status endpoint */
    stats: () => ({ calls, queued: queue.length, cached: cache.size, inflight: inflight.size, windowUsed: stamps.length, blockedUntil }),
    /** seed the cache (tests, snapshots) */
    seed(path: string, data: unknown, fetchedAt = now()) {
      cache.set(path, { data, fetchedAt });
    },
  };
}

export type Upstream = ReturnType<typeof createUpstream>;
