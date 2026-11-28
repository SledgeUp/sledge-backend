import type { Catalog } from "@vertigo/consumer-contracts";
// Explicit design fixtures, not sourced live markets; no financial execution path.
export function fixtureCatalog(): Catalog {
  // Rolling fictional catalog; the practice review freezes its displayed close and expiry.
  const today = new Date();
  const closeAt = new Date(
    Date.UTC(today.getUTCFullYear(), today.getUTCMonth() + 1, 15, 12),
  ).toISOString();
  const rows = [
    [
      "cricket-180",
      "Cricket",
      "Will the home team score at least 180 runs?",
      "Official final scorecard of the sample T20.",
    ],
    [
      "cricket-wickets",
      "Cricket",
      "Will the opening partnership reach 50 runs?",
      "A sample cricket question.",
    ],
    [
      "football-score",
      "Football",
      "Will both teams score?",
      "Full-time result, excluding extra time.",
    ],
    [
      "football-goals",
      "Football",
      "Will there be at least three goals?",
      "Full-time result, excluding extra time.",
    ],
    [
      "film-pick",
      "Culture",
      "Will Film A win best picture?",
      "Fictional award ceremony.",
    ],
    [
      "tech-launch",
      "Technology",
      "Will a new device be announced this week?",
      "Fictional announcement example.",
    ],
  ] as const;
  return {
    provenance: "fixture",
    freshness: "fixture",
    asOf: today.toISOString(),
    executionEnabled: false,
    items: rows.map(([id, category, title, description]) => ({
      id,
      category,
      title,
      description,
      sourceId: "vertigo-fixture",
      sourceLabel: "Vertigo sample",
      criteriaVersion: "1",
      closeAt,
      status: Date.now() < Date.parse(closeAt) ? "open" : "closed",
      provenance: "fixture",
    })),
  };
}
