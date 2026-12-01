// Engineer A: live cricket scores from CricketData.org (https://cricketdata.org), used only when
// CRICKETDATA_API_KEY is set. The free plan allows about 100 requests a day, so results are cached
// for two minutes. This feeds the "Live scores" strip on Explore; automatic micro-pools run on
// replays until a provider with ball-by-ball data is connected.
import type { LiveScore } from "@vertigo/consumer-contracts";

type Raw = {
  id?: string;
  name?: string;
  status?: string;
  teams?: string[];
  score?: { r?: number; w?: number; o?: number; inning?: string }[];
  matchStarted?: boolean;
  matchEnded?: boolean;
};

export function parseCurrentMatches(body: unknown): LiveScore[] {
  const data = (body as { data?: Raw[] } | null)?.data;
  if (!Array.isArray(data)) return [];
  return data
    .filter((m) => m && m.matchStarted && !m.matchEnded && typeof m.id === "string")
    .map((m) => ({
      id: m.id!,
      title: String(m.name ?? "Live match").slice(0, 120),
      teams: (m.teams ?? []).map(String).slice(0, 2),
      scoreline: (m.score ?? [])
        .map((s) => `${String(s.inning ?? "").replace(/\s+Inning\s+\d+$/i, "")} ${s.r ?? 0}/${s.w ?? 0} (${s.o ?? 0} ov)`.trim())
        .join(" · "),
      status: String(m.status ?? "Live").slice(0, 120),
      source: "CricketData.org",
    }));
}

export function cricketDataScores(options: { apiKey?: string; fetch?: typeof fetch; ttlMs?: number } = {}) {
  const get = options.fetch ?? fetch;
  const ttl = options.ttlMs ?? 120_000;
  let cache: { at: number; scores: LiveScore[] } | null = null;
  return async function liveScores(): Promise<LiveScore[]> {
    if (!options.apiKey) return [];
    if (cache && Date.now() - cache.at < ttl) return cache.scores;
    try {
      const res = await get(`https://api.cricapi.com/v1/currentMatches?apikey=${encodeURIComponent(options.apiKey)}&offset=0`, {
        signal: AbortSignal.timeout(5000),
      });
      const scores = res.ok ? parseCurrentMatches(await res.json()) : [];
      cache = { at: Date.now(), scores };
      return scores;
    } catch {
      cache = { at: Date.now(), scores: cache?.scores ?? [] };
      return cache.scores;
    }
  };
}
