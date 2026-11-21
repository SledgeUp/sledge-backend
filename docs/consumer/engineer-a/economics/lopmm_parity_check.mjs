// Checks lopmm_model.py (Python Decimal) against the real packages/lopmm-core implementation on a
// prior-seeded book: same blocks, same target distributions, compare cost and payout vectors.
// Run from this directory after `python3 d02_joint_benchmark.py`:  node lopmm_parity_check.mjs
// Requires `pnpm --filter @vertigo/lopmm-core build` (uses its dist output).
import { readFileSync } from 'node:fs';
import { LopmmMarket } from '../../../../packages/lopmm-core/dist/index.js';

const fx = JSON.parse(readFileSync(new URL('./lopmm-parity-fixtures.json', import.meta.url)));
const WAD = 10n ** 18n;
const market = LopmmMarket.fromSnapshot({
  engineId: 'parity', eventCount: fx.eventCount, liquidityWad: BigInt(fx.liquidityWad), feeBps: 0n,
  probabilityFloorWad: 1n, targetRule: 'proportional', version: 0n,
  blocks: fx.blocks.map((b) => ({ mask: b.mask, valuesWad: b.valuesWad.map(BigInt) })),
});
const toNum = (wad) => Number(wad) / 1e18;
let worst = 0;
for (const t of fx.trades) {
  const p = market.tradeDistribution(t.mask, t.targetWad.map(BigInt));
  const cost = toNum(p.costWad);
  const dc = Math.abs(cost - Number(t.expectedCost));
  const dp = Math.max(...p.payoutTable.map((r, i) => Math.abs(toNum(r.payoutWad) - Number(t.expectedPayout[i]))));
  worst = Math.max(worst, dc, dp);
  console.log(`mask ${t.mask}: lopmm-core cost ${cost.toFixed(9)} vs python ${Number(t.expectedCost).toFixed(9)}; max payout diff ${dp.toExponential(2)}`);
}
console.log(worst < 1e-6 ? `PARITY OK (max abs diff ${worst.toExponential(2)} points)` : `PARITY FAILED (max abs diff ${worst})`);
process.exit(worst < 1e-6 ? 0 : 1);
