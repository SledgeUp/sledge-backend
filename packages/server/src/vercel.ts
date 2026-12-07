// Vercel entry. scripts/build-vercel.mjs bundles this file into one Vercel Function, so the
// workspace's extensionless TypeScript imports never reach Node's ESM resolver at run time.
import { getRequestListener } from "@hono/node-server";
import { createServer } from "./app";

export default getRequestListener(createServer(process.env).fetch);
