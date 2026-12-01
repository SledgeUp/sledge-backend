// Engineer A: external venue port (C3). Overtime V2 on Base is the selected parlay venue
// (docs/consumer/engineer-a/c0/C0_VENUES.md). Its league catalog is public; markets, quotes and
// the Merkle proofs `trade()` needs require an approved API key, and joint execution additionally
// needs the audited vault and Overtime's written terms confirmation. Until then execution is
// reported as disabled: never simulated as live.
import { ConsumerError, type VenueStatus } from "@vertigo/consumer-contracts";

export interface VenuePort {
  status(): Promise<VenueStatus>;
  quote(input: { legs: { gameId: string; position: number }[]; stake: string }): Promise<never>;
}

type Options = { apiKey?: string; baseUrl?: string; fetch?: typeof fetch; ttlMs?: number };

export function overtimeVenue(options: Options = {}): VenuePort {
  const base = options.baseUrl ?? "https://api.overtime.io/overtime-v2";
  const get = options.fetch ?? fetch;
  const ttl = options.ttlMs ?? 10 * 60_000;
  let cache: { at: number; leagues: VenueStatus["leagues"] } | null = null;
  async function leagues() {
    if (cache && Date.now() - cache.at < ttl) return cache.leagues;
    const res = await get(base + "/sports", { headers: { accept: "application/json" } });
    if (!res.ok) throw new ConsumerError("UNAVAILABLE", "The venue catalog could not be read.");
    const body = (await res.json()) as Record<string, { id: number; sport: string; label: string; hidden?: boolean }>;
    const list = Object.values(body)
      .filter((l) => !l.hidden && (l.sport === "Cricket" || l.sport === "Soccer"))
      .map((l) => ({ id: l.id, sport: l.sport, label: l.label }))
      .sort((a, b) => a.sport.localeCompare(b.sport) || a.label.localeCompare(b.label));
    cache = { at: Date.now(), leagues: list };
    return list;
  }
  return {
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
