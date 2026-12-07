// Engineer A: football-data.org (https://www.football-data.org) as the official-results source.
// The free tier covers the Premier League and Champions League at 10 requests a minute, so every
// response is cached in consumer.provider_cache: one quota shared by all concurrent drains.
import type { Database } from "../db";

export type FdTeam = {
  id: number;
  name: string;
  shortName?: string;
  tla?: string;
};
export type FdScore = { home: number | null; away: number | null };
export type FdMatch = {
  id: number;
  utcDate: string;
  status: string;
  competition?: { code?: string; name?: string };
  homeTeam: FdTeam;
  awayTeam: FdTeam;
  score: {
    winner: string | null;
    duration?: string;
    fullTime: FdScore;
    regularTime?: FdScore;
  };
};
export type FdStandingRow = {
  position: number;
  team: FdTeam;
  points: number;
  playedGames: number;
};
export type FdStandings = {
  season?: { startDate?: string; endDate?: string; currentMatchday?: number };
  standings: { type: string; table: FdStandingRow[] }[];
};
export type Fetched<T> = { body: T; fetchedAt: Date; url: string };

export type FootballData = {
  configured: boolean;
  standings(db: Database, maxAgeSec: number): Promise<Fetched<FdStandings>>;
  match(db: Database, id: number, maxAgeSec: number): Promise<Fetched<FdMatch>>;
  upcoming(db: Database, code: "PL" | "CL", days: number): Promise<FdMatch[]>;
};

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly retryInSec: number,
  ) {
    super(message);
  }
}

export function footballData(opts: {
  token?: string;
  fetch?: typeof fetch;
  base?: string;
}): FootballData {
  const base = opts.base ?? "https://api.football-data.org/v4";
  const get = opts.fetch ?? fetch;

  async function cached<T>(
    db: Database,
    key: string,
    path: string,
    maxAgeSec: number,
  ): Promise<Fetched<T>> {
    const url = base + path;
    const hit = (
      await db.query<{ body: T; fetched_at: Date }>(
        `SELECT body, fetched_at FROM consumer.provider_cache WHERE key=$1 AND fetched_at > now() - ($2 || ' seconds')::interval`,
        [key, String(maxAgeSec)],
      )
    ).rows[0];
    if (hit)
      return { body: hit.body, fetchedAt: new Date(hit.fetched_at), url };
    if (!opts.token)
      throw new ProviderError("football-data.org is not configured.", 3600);
    const res = await get(url, {
      headers: { "X-Auth-Token": opts.token },
      signal: AbortSignal.timeout(8000),
    });
    if (res.status === 429)
      throw new ProviderError("football-data.org rate limit reached.", 60);
    if (res.status === 404)
      throw new ProviderError("football-data.org has no such fixture.", 1800);
    if (!res.ok)
      throw new ProviderError(`football-data.org answered ${res.status}.`, 120);
    const body = (await res.json()) as T;
    const fetchedAt = new Date();
    await db.query(
      `INSERT INTO consumer.provider_cache(key,body,fetched_at,expires_at) VALUES($1,$2::jsonb,$3,$3::timestamptz + interval '1 day')
       ON CONFLICT (key) DO UPDATE SET body=EXCLUDED.body, fetched_at=EXCLUDED.fetched_at, expires_at=EXCLUDED.expires_at`,
      [key, JSON.stringify(body), fetchedAt.toISOString()],
    );
    return { body, fetchedAt, url };
  }

  return {
    configured: !!opts.token,
    standings: (db, maxAgeSec) =>
      cached<FdStandings>(
        db,
        "fd:standings:PL",
        "/competitions/PL/standings",
        maxAgeSec,
      ),
    match: (db, id, maxAgeSec) =>
      cached<FdMatch>(db, `fd:match:${id}`, `/matches/${id}`, maxAgeSec),
    async upcoming(db, code, days) {
      const from = new Date();
      const to = new Date(Date.now() + days * 86_400_000);
      const d = (x: Date) => x.toISOString().slice(0, 10);
      const r = await cached<{ matches?: FdMatch[] }>(
        db,
        `fd:upcoming:${code}:${d(from)}:${days}`,
        `/competitions/${code}/matches?dateFrom=${d(from)}&dateTo=${d(to)}`,
        600,
      );
      return (r.body.matches ?? []).filter((m) =>
        ["SCHEDULED", "TIMED"].includes(m.status),
      );
    },
  };
}
