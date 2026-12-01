/**
 * Starts a replay match room on a running backend (operators only; uses the job secret).
 *
 *   API=http://localhost:4000 CONSUMER_JOB_SECRET=... pnpm live:start cricket [--over-seconds 90] [--start 0]
 *   API=... pnpm live:start football [--seconds-per-minute 6] [--start 0]
 *
 * --start skips ahead: an over index across both innings (cricket) or a match-minute index (football).
 */
const sport = process.argv[2];
const flag = (name: string, fallback: number) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? Number(process.argv[i + 1]) : fallback;
};
const fixture = sport === "cricket" ? "cricsheet-1415755" : sport === "football" ? "statsbomb-3869685" : null;
if (!fixture) throw new Error("Usage: pnpm live:start cricket|football [--over-seconds N] [--seconds-per-minute N] [--start N]");
const api = process.env.API ?? "http://localhost:4000";
const res = await fetch(`${api}/api/v1/internal/live/start`, {
  method: "POST",
  headers: { authorization: `Bearer ${process.env.CONSUMER_JOB_SECRET ?? ""}`, "content-type": "application/json" },
  body: JSON.stringify({
    fixture,
    overSeconds: flag("over-seconds", 90),
    secondsPerMinute: flag("seconds-per-minute", 6),
    startIndex: flag("start", 0),
  }),
});
const body = await res.json();
if (!res.ok) throw new Error(JSON.stringify(body));
console.log(`Started ${sport} replay ${body.data.id}; it ends at ${body.data.endsAt}.`);
