// Local / long-running entry: `pnpm --filter @vertigo/server dev` (reads .env.local).
import { serve } from "@hono/node-server";
import { createServer } from "./app";

const port = Number(process.env.PORT ?? 4000);
serve({ fetch: createServer(process.env).fetch, port });
console.log(`Sledge backend listening on http://localhost:${port}`);
