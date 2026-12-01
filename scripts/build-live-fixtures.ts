/**
 * Builds the compact replay fixtures in packages/consumer-api/src/live/fixtures from source data.
 *
 *   Cricket:  Cricsheet ball-by-ball JSON (https://cricsheet.org, ODC-BY 1.0), e.g. 1415755.json
 *             from icc_mens_t20_world_cup_male_json.zip
 *   Football: StatsBomb Open Data events JSON (https://github.com/statsbomb/open-data), e.g.
 *             data/events/3869685.json
 *
 *   pnpm exec tsx scripts/build-live-fixtures.ts --cricsheet <file> --statsbomb <file> [--title-cricket ..] [--title-football ..]
 *
 * Only derived per-over totals and goal times are kept, with attribution.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

const arg = (name: string) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
};
const out = new URL("../packages/consumer-api/src/live/fixtures/", import.meta.url).pathname;

function cricket(file: string, title?: string) {
  const d = JSON.parse(readFileSync(file, "utf8"));
  const info = d.info;
  const id = basename(file, ".json");
  const innings = (d.innings as any[]).slice(0, 2).map((inn) => ({
    team: inn.team as string,
    overs: (inn.overs as any[]).map((o) => ({
      n: (o.over as number) + 1,
      runs: (o.deliveries as any[]).reduce((s, b) => s + (b.runs?.total ?? 0), 0),
      wickets: (o.deliveries as any[]).reduce((s, b) => s + (b.wickets?.length ?? 0), 0),
    })),
  }));
  const winner = info.outcome?.winner as string | undefined;
  const by = info.outcome?.by ? Object.entries(info.outcome.by).map(([k, v]) => `${v} ${k}`).join(" ") : "";
  const fixture = {
    sport: "cricket",
    id: `cricsheet-${id}`,
    title: title ?? `${info.event?.name ?? "Match"}${info.event?.stage ? " " + info.event.stage.toLowerCase() : ""}`,
    date: info.dates?.[0],
    venue: info.venue,
    home: info.teams[0],
    away: info.teams[1],
    result: winner ? `${winner} won by ${by}` : "No result",
    innings,
    source: "Cricsheet",
    sourceUrl: "https://cricsheet.org",
    license: "Open Data Commons Attribution License (ODC-BY 1.0)",
  };
  writeFileSync(`${out}${fixture.id}.json`, JSON.stringify(fixture, null, 1) + "\n");
  console.log(`cricket: ${fixture.id} ${fixture.home} v ${fixture.away}, overs ${innings.map((i) => i.overs.length).join("+")}, ${fixture.result}`);
}

function football(file: string, title?: string) {
  const events = JSON.parse(readFileSync(file, "utf8")) as any[];
  const id = basename(file, ".json");
  const teams = events.filter((e) => e.type?.name === "Starting XI").map((e) => e.team.name as string);
  const periods = [1, 2, 3, 4]
    .map((p) => {
      const inPeriod = events.filter((e) => e.period === p);
      if (!inPeriod.length) return null;
      return { period: p, start: Math.min(...inPeriod.map((e) => e.minute)), end: Math.max(...inPeriod.map((e) => e.minute)) + 1 };
    })
    .filter(Boolean);
  const goals = events
    .filter((e) => e.period <= 4)
    .filter((e) => (e.type?.name === "Shot" && e.shot?.outcome?.name === "Goal") || e.type?.name === "Own Goal For")
    .map((e) => ({
      period: e.period as number,
      minute: e.minute as number,
      team: e.team.name as string,
      player: e.player?.name ?? null,
      penalty: e.shot?.type?.name === "Penalty",
      ownGoal: e.type?.name === "Own Goal For",
    }));
  const score = (t: string) => goals.filter((g) => g.team === t).length;
  const fixture = {
    sport: "football",
    id: `statsbomb-${id}`,
    title: title ?? "Football match",
    home: teams[0],
    away: teams[1],
    result: `${teams[0]} ${score(teams[0]!)}–${score(teams[1]!)} ${teams[1]} after ${periods.length > 2 ? "extra time" : "90 minutes"}`,
    periods,
    goals,
    source: "StatsBomb Open Data",
    sourceUrl: "https://github.com/statsbomb/open-data",
    license: "StatsBomb Open Data user agreement (non-commercial use, credit StatsBomb)",
  };
  writeFileSync(`${out}${fixture.id}.json`, JSON.stringify(fixture, null, 1) + "\n");
  console.log(`football: ${fixture.id} ${fixture.result}; goals at ${goals.map((g) => g.minute + "'").join(", ")}`);
}

const c = arg("cricsheet");
const f = arg("statsbomb");
if (!c && !f) throw new Error("Pass --cricsheet and/or --statsbomb");
if (c) cricket(c, arg("title-cricket"));
if (f) football(f, arg("title-football"));
