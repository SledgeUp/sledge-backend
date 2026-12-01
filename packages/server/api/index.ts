// Vercel entry: every path is rewritten here (vercel.json); Vercel runs it as a web handler.
import { createServer } from "../src/app";

const app = createServer(process.env);
export default { fetch: app.fetch };
