import { existsSync } from "node:fs";
import { postgres } from "./db";
import { migrate } from "./migrations";
if (existsSync(".env.local")) process.loadEnvFile(".env.local");
const url = process.env.CONSUMER_MIGRATION_DATABASE_URL;
if (!url)
  throw new Error(
    "CONSUMER_MIGRATION_DATABASE_URL is required; never migrate using the runtime role.",
  );
const db = postgres(url);
try {
  await migrate(db);
  console.log("Consumer migrations applied.");
} finally {
  await db.close();
}
