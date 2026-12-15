// Overtime catalog: normalization against a recorded real response, plus stale, unavailable and rate-limit behavior.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { overtimeVenue } from "./venue";

const fixture = JSON.parse(
  readFileSync(
    new URL("./__fixtures__/overtime-sports.json", import.meta.url),
    "utf8",
  ),
) as { rows: Record<string, unknown> };
const ok = (body: unknown) =>
  new Response(JSON.stringify(body), { status: 200 });

describe("overtime catalog", () => {
  it("lists visible cricket and soccer leagues with source, resolution feed and a link", async () => {
    const v = overtimeVenue({
      fetch: (async () => ok(fixture.rows)) as typeof fetch,
    });
    const c = await v.catalog();
    expect(c).toMatchObject({
      source: "overtime-v2",
      status: "fresh",
      message: null,
      action: "link",
      markets: { available: false },
    });
    expect(c.leagues.length).toBeGreaterThan(5);
    expect(
      c.leagues.every(
        (l) =>
          l.id === `overtime-v2:${l.sourceId}` &&
          ["Cricket", "Soccer"].includes(l.sport) &&
          l.sourceUrl.startsWith("https://"),
      ),
    ).toBe(true);
    expect(
      c.leagues.find((l) => l.label === "Indian Premier League"),
    ).toMatchObject({ sport: "Cricket", sourceId: 20 });
    expect(c.leagues.find((l) => l.label === "EPL")).toMatchObject({
      sport: "Soccer",
      drawAvailable: true,
      resolution: { regularTime: true },
    });
    const hidden = Object.values(
      fixture.rows as Record<string, { hidden?: boolean; label: string }>,
    ).filter((r) => r.hidden);
    for (const h of hidden)
      expect(c.leagues.some((l) => l.label === h.label)).toBe(false);
  });
  it("drops malformed rows and duplicates", async () => {
    const v = overtimeVenue({
      fetch: (async () =>
        ok({
          a: { id: 1, sport: "Cricket", label: "IPL" },
          b: { id: 1, sport: "Cricket", label: "IPL again" },
          c: { id: "x", sport: "Cricket", label: "bad id" },
          d: { id: 2, sport: "Cricket", label: " " },
          e: { id: 3, sport: "Hockey", label: "NHL" },
          f: null,
        })) as typeof fetch,
    });
    const c = await v.catalog();
    expect(c.leagues.map((l) => l.label)).toEqual(["IPL"]);
  });
  it("shows the last read as stale when Overtime stops answering, and says unavailable if it never answered", async () => {
    let up = true;
    const v = overtimeVenue({
      ttlMs: 0,
      fetch: (async () =>
        up
          ? ok(fixture.rows)
          : new Response("no", { status: 503 })) as typeof fetch,
    });
    const first = await v.catalog();
    up = false;
    const second = await v.catalog();
    expect(second).toMatchObject({
      status: "stale",
      message: "Overtime isn't answering; showing the last read.",
      fetchedAt: first.fetchedAt,
    });
    expect(second.leagues).toEqual(first.leagues);
    const never = await overtimeVenue({
      fetch: (async () => new Response("no", { status: 503 })) as typeof fetch,
    }).catalog();
    expect(never).toMatchObject({
      status: "unavailable",
      leagues: [],
      fetchedAt: null,
    });
  });
  it("backs off after a rate limit instead of calling again", async () => {
    let calls = 0;
    const v = overtimeVenue({
      ttlMs: 0,
      fetch: (async () => {
        calls++;
        return new Response("slow", { status: 429 });
      }) as typeof fetch,
    });
    await v.catalog();
    const again = await v.catalog();
    expect(calls).toBe(1);
    expect(again.message).toMatch(/slow down/);
  });
});
