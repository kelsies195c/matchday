import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createUpstream, TTL } from "@/server/upstream";

const ok = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });

beforeEach(() => vi.useFakeTimers({ now: new Date("2026-12-19T15:00:00Z") }));
afterEach(() => vi.useRealTimers());

describe("upstream rate limit", () => {
  it("never makes more than 10 calls in any 60 s window under a burst of 100 requests", async () => {
    const times: number[] = [];
    const up = createUpstream({
      token: "t",
      maxWaitMs: Infinity,
      fetchImpl: (async (url: string) => {
        times.push(Date.now());
        return ok({ url });
      }) as unknown as typeof fetch,
    });
    const all = Promise.all(Array.from({ length: 100 }, (_, i) => up.get(`/r/${i}`, TTL.standings)));
    await vi.advanceTimersByTimeAsync(11 * 60_000);
    const results = await all;
    expect(results).toHaveLength(100);
    expect(times).toHaveLength(100);
    for (const t of times) expect(times.filter((x) => x >= t && x < t + 60_000).length).toBeLessThanOrEqual(10);
  });

  it("coalesces identical in-flight requests and caches them by URL", async () => {
    const fetchImpl = vi.fn(async () => ok({ n: 1 })) as unknown as typeof fetch;
    const up = createUpstream({ token: "t", fetchImpl });
    const burst = await Promise.all(Array.from({ length: 100 }, () => up.get("/matches", TTL.live)));
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(burst.every((r) => (r.data as { n: number }).n === 1)).toBe(true);
    await up.get("/matches", TTL.live);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("refetches after the TTL", async () => {
    let n = 0;
    const up = createUpstream({ token: "t", fetchImpl: (async () => ok({ n: ++n })) as unknown as typeof fetch });
    expect((await up.get<{ n: number }>("/m", TTL.live)).data.n).toBe(1);
    vi.advanceTimersByTime(TTL.live + 1);
    expect((await up.get<{ n: number }>("/m", TTL.live)).data.n).toBe(2);
  });

  it("serves the stale copy, labelled, on 429 and pauses calls until the reset", async () => {
    let calls = 0;
    const up = createUpstream({
      token: "t",
      fetchImpl: (async () => {
        calls++;
        return calls === 1 ? ok({ v: "old" }) : new Response("{}", { status: 429, headers: { "X-RequestCounter-Reset": "30" } });
      }) as unknown as typeof fetch,
    });
    await up.get("/s", TTL.standings);
    vi.advanceTimersByTime(TTL.standings + 1);
    const r = await up.get<{ v: string }>("/s", TTL.standings);
    expect(r.stale).toBe(true);
    expect(r.data.v).toBe("old");
    expect(up.stats().blockedUntil).toBeGreaterThan(Date.now());
    // While blocked, a new request waits in the queue and the stale copy is served after staleAfterMs.
    const p = up.get<{ v: string }>("/s", TTL.standings);
    await vi.advanceTimersByTimeAsync(3000);
    expect((await p).stale).toBe(true);
    expect(calls).toBe(2);
  });

  it("throws when nothing is cached and the call fails", async () => {
    const up = createUpstream({ token: "t", fetchImpl: (async () => new Response("{}", { status: 403 })) as unknown as typeof fetch });
    await expect(up.get("/x", TTL.live)).rejects.toThrow(/403/);
  });

  it("fails fast with nothing cached when the window is full, and the retry gets the fetched copy", async () => {
    let calls = 0;
    const up = createUpstream({ token: "t", limit: 1, fetchImpl: (async () => (calls++, ok({ n: calls }))) as unknown as typeof fetch });
    await up.get("/a", TTL.live); // uses the only call of this window
    const p = up.get("/b", TTL.live);
    const caught = p.catch((e: Error) => e);
    await vi.advanceTimersByTimeAsync(8_000);
    expect(((await caught) as Error).message).toMatch(/busy/);
    await vi.advanceTimersByTimeAsync(60_000); // the queued fetch still runs
    expect(calls).toBe(2);
    expect((await up.get<{ n: number }>("/b", TTL.live)).data.n).toBe(2);
  });

  it("puts user requests ahead of pre-warming", async () => {
    const order: string[] = [];
    const up = createUpstream({
      token: "t",
      limit: 1,
      maxWaitMs: Infinity,
      fetchImpl: (async (url: string) => {
        order.push(url.split("/v4")[1]);
        return ok({});
      }) as unknown as typeof fetch,
    });
    const warm = ["/w1", "/w2", "/w3"].map((p) => up.get(p, TTL.season, "warm"));
    const user = up.get("/u", TTL.season, "user");
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await Promise.all([...warm, user]);
    expect(order).toEqual(["/w1", "/u", "/w2", "/w3"]);
  });
});

describe("pre-warming leaves room for fans", () => {
  it("a cold start full of warm jobs still serves a fan's request at once", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-19T15:00:00Z") });
    const order: string[] = [];
    const up = createUpstream({
      token: "t",
      limit: 9,
      fetchImpl: (async (url: string) => {
        order.push(url.split("/v4")[1]);
        return ok({});
      }) as unknown as typeof fetch,
    });
    const warm = Array.from({ length: 14 }, (_, i) => up.get(`/w${i}`, TTL.season, "warm"));
    expect(order).toHaveLength(4); // half of the window
    const fan = await Promise.all(["/a", "/b", "/c", "/d", "/e"].map((p) => up.get(p, TTL.season)));
    expect(fan).toHaveLength(5);
    expect(order).toHaveLength(9);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await Promise.all(warm);
    vi.useRealTimers();
  });
});

describe("a fan joining a queued warm-up", () => {
  it("lifts that request to fan priority", async () => {
    vi.useFakeTimers({ now: new Date("2026-12-19T15:00:00Z") });
    const order: string[] = [];
    const up = createUpstream({
      token: "t",
      limit: 4,
      fetchImpl: (async (url: string) => {
        order.push(url.split("/v4")[1]);
        return ok({});
      }) as unknown as typeof fetch,
    });
    const warm = ["/w1", "/w2", "/w3", "/w4", "/w5"].map((p) => up.get(p, TTL.season, "warm"));
    expect(order).toEqual(["/w1", "/w2"]); // warm-up may use half the window
    await up.get("/w5", TTL.season); // a fan wants the same URL: served now, not after the warm queue
    expect(order).toEqual(["/w1", "/w2", "/w5"]);
    await vi.advanceTimersByTimeAsync(5 * 60_000);
    await Promise.all(warm);
    vi.useRealTimers();
  });
});
