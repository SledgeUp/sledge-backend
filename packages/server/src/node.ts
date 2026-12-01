// Local / long-running entry: `pnpm --filter @vertigo/server dev` (reads .env.local).
import { serve } from "@hono/node-server";
import { createServer } from "./app";

const port = Number(process.env.PORT ?? 4000);
const app = createServer(process.env);
serve({ fetch: app.fetch, port });
console.log(`Sledge backend listening on http://localhost:${port}`);

// Live rooms need the keeper every few seconds: micro-pools open and close with each over or
// 10-minute window. A long-running server drives the job drain itself; on Vercel a scheduler
// calls the same endpoint.
const tick = Number(process.env.LIVE_TICK_SECONDS ?? 0);
if (tick > 0 && process.env.CONSUMER_JOB_SECRET) {
  let running = false;
  setInterval(async () => {
    if (running) return;
    running = true;
    try {
      const res = await app.fetch(
        new Request(`http://localhost:${port}/api/v1/internal/jobs/drain`, {
          method: "POST",
          headers: { authorization: `Bearer ${process.env.CONSUMER_JOB_SECRET}` },
        }),
      );
      const body = (await res.json().catch(() => null)) as { data?: { live?: { done: string[]; failed: string[] } } } | null;
      const live = body?.data?.live;
      if (live && (live.done.length || live.failed.length)) console.log("live:", JSON.stringify(live));
    } catch (e) {
      console.warn("keeper tick failed:", e instanceof Error ? e.message : e);
    } finally {
      running = false;
    }
  }, tick * 1000);
  console.log(`Keeper ticking every ${tick}s`);
}
