import { matchdayCompetitionMigration } from "./db/matchday-competition-migrations";
import { matchdayParticipationMigration } from "./db/matchday-participation-migrations";
import { matchdayTemplateMigration } from "./db/matchday-template-migrations";
import { activityMigration } from "./db/activity-migrations";
import { matchdayMigration } from "./db/matchday-migrations";
import { sharedParlayMigration } from "./db/shared-parlay-migrations";
import { createHash } from "node:crypto";
import type { Database } from "./db";
import { socialMigrations } from "./db/social-migrations";
import { practiceMigrations } from "./db/practice-migrations";
import { parlayMigrations } from "./db/parlay-migrations";
import { careMigrations } from "./db/care-migrations";
import { economicsMigrations } from "./economics/migrations";
import { marketMigrations } from "./db/market-migrations";
import { chatMigrations } from "./db/chat-migrations";
import { accountMigrations } from "./db/account-migrations";
import { resolutionMigrations } from "./db/resolution-migrations";
import { opsMigrations } from "./db/ops-migrations";
export const migrationManifest: readonly { id: string; sql: string }[] = [
  ...socialMigrations,
  ...practiceMigrations,
  ...parlayMigrations,
  ...careMigrations,
  ...economicsMigrations,
  ...marketMigrations,
  ...chatMigrations,
  ...resolutionMigrations,
  ...accountMigrations,
  sharedParlayMigration,
  matchdayMigration,
  activityMigration,
  matchdayTemplateMigration,
  matchdayParticipationMigration,
  matchdayCompetitionMigration,
  ...opsMigrations,
];
export async function migrate(db: Database) {
  await db.transaction(async (tx) => {
    await tx.query("SELECT pg_advisory_xact_lock(7120031)");
    await tx.query("CREATE SCHEMA IF NOT EXISTS consumer");
    await tx.query(
      "CREATE TABLE IF NOT EXISTS consumer.migrations (id text PRIMARY KEY, checksum text NOT NULL, applied_at timestamptz NOT NULL DEFAULT now())",
    );
    for (const m of migrationManifest) {
      const checksum = createHash("sha256").update(m.sql).digest("hex");
      const existing = (
        await tx.query<{ checksum: string }>(
          "SELECT checksum FROM consumer.migrations WHERE id=$1",
          [m.id],
        )
      ).rows[0];
      if (existing) {
        if (existing.checksum !== checksum)
          throw new Error("Migration checksum mismatch: " + m.id);
        continue;
      }
      await tx.query(m.sql);
      await tx.query(
        "INSERT INTO consumer.migrations(id,checksum) VALUES($1,$2)",
        [m.id, checksum],
      );
    }
  });
}
