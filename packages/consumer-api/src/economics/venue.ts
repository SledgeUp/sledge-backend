// Engineer A: external venue port (C3). Overtime V2 on Base is the selected parlay venue
// (docs/consumer/engineer-a/c0/C0_VENUES.md). Its league catalog is public; markets, quotes and
// the Merkle proofs `trade()` needs require an approved API key, and joint execution additionally
// needs the audited vault and Overtime's written terms confirmation. Until then execution is
// reported as disabled: never simulated as live.
import { ConsumerError, type ExternalCatalog, type ExternalLeague, type VenueStatus } from "@vertigo/consumer-contracts";

export interface VenuePort {
  status(): Promise<VenueStatus>;
  catalog(): Promise<ExternalCatalog>;
  quote(input: { legs: { gameId: string; position: number }[]; stake: string }): Promise<never>;
}

type Options = { apiKey?: string; baseUrl?: string; fetch?: typeof fetch; ttlMs?: number };

export function overtimeVenue(options: Options = {}): VenuePort {
  const base = options.baseUrl ?? "https://api.overtime.io/overtime-v2";
  const get = options.fetch ?? fetch;
  const ttl = options.ttlMs ?? 10 * 60_000;
  type Row = { id?: unknown; sport?: unknown; label?: unknown; hidden?: unknown; provider?: unknown; matchResolveType?: unknown; scoringType?: unknown; isDrawAvailable?: unknown };
  const SOURCE_URL = "https://overtime.io";
  let last: { at: number; leagues: ExternalLeague[] } | null = null;
  let backoffUntil = 0;
  /** Normalizes the venue's league list: drops hidden, malformed and other-sport rows, dedupes by id. */
  function normalize(body: unknown, fetchedAt: string): ExternalLeague[] {
    const seen = new Map<number, ExternalLeague>();
    for (const r of Object.values((body ?? {}) as Record<string, Row>)) {
      if (!r || typeof r !== "object" || r.hidden === true) continue;
      if (typeof r.id !== "number" || typeof r.label !== "string" || !r.label.trim()) continue;
      if (r.sport !== "Cricket" && r.sport !== "Soccer") continue;
      if (seen.has(r.id)) continue;
      seen.set(r.id, {
        id: `overtime-v2:${r.id}`, source: "overtime-v2", sourceId: r.id, sport: r.sport, label: r.label.trim(),
        resolution: { feed: typeof r.provider === "string" ? r.provider : null, regularTime: r.matchResolveType === "regular", scoring: typeof r.scoringType === "string" ? r.scoringType : null },
        drawAvailable: r.isDrawAvailable === true, sourceUrl: SOURCE_URL, fetchedAt,
      });
    }
    return [...seen.values()].sort((a, b) => a.sport.localeCompare(b.sport) || a.label.localeCompare(b.label));
  }
  async function catalog(): Promise<ExternalCatalog> {
    const marketsNote = { available: false as const, reason: "Overtime markets, quotes and trade proofs need an approved API key." };
    const out = (status: ExternalCatalog["status"], message: string | null): ExternalCatalog => ({
      source: "overtime-v2", status, fetchedAt: last ? new Date(last.at).toISOString() : null, message, leagues: last?.leagues ?? [],
      markets: marketsNote, action: "link", sourceUrl: SOURCE_URL,
    });
    if (last && Date.now() - last.at < ttl) return out("fresh", null);
    if (Date.now() < backoffUntil) return out(last ? "stale" : "unavailable", "Overtime asked us to slow down; showing the last read.");
    try {
      const res = await get(base + "/sports", { headers: { accept: "application/json" }, signal: AbortSignal.timeout(8000) });
      if (res.status === 429) { backoffUntil = Date.now() + 60_000; return out(last ? "stale" : "unavailable", "Overtime rate limit reached; showing the last read."); }
      if (!res.ok) throw new Error(String(res.status));
      const at = Date.now();
      const leagues = normalize(await res.json(), new Date(at).toISOString());
      if (!leagues.length) throw new Error("empty");
      last = { at, leagues };
      return out("fresh", null);
    } catch {
      backoffUntil = Date.now() + 30_000;
      return out(last ? "stale" : "unavailable", last ? "Overtime isn't answering; showing the last read." : "Overtime isn't answering.");
    }
  }
  async function leagues(): Promise<VenueStatus["leagues"]> {
    const c = await catalog();
    if (c.status === "unavailable") throw new ConsumerError("UNAVAILABLE", "The venue catalog could not be read.");
    return c.leagues.map((l) => ({ id: l.sourceId, sport: l.sport, label: l.label }));
  }
  return {
    catalog,
    async status() {
      return {
        venue: "overtime-v2",
        chain: "base",
        catalog: options.apiKey ? "markets" : "leagues-only",
        execution: "disabled",
        reason: options.apiKey
          ? "Joint execution needs the audited vault and Overtime's written terms confirmation (C3 gate)."
          : "Overtime markets, quotes and trade proofs need an approved API key (C3 gate).",
        leagues: await leagues(),
        checkedAt: new Date().toISOString(),
      };
    },
    async quote() {
      throw new ConsumerError("UNAVAILABLE", "Venue execution is not enabled yet: Overtime API key and vault audit are pending.");
    },
  };
}
