# Engineer A: A0 discovery outputs (16 November 2026)

Discussion inputs for the D02, D03 and D08 decisions and for the shared-contract freeze.

> **Update, 21 November 2026:** the hybrid direction confirmed on 17 November supersedes the independent-markets model behind items 3–5 below. Those documents are kept as a labelled **control baseline**. Items 1–2 (venue and legacy inventories) are unaffected. **Nothing here closes a decision, changes code, or touches shared files, chain state or deployments.** See [ENGINEER_A.md](../ENGINEER_A.md), section A0.

| A0 item | Document | Summary |
|---|---|---|
| 1. Venue dependencies | [VENUE_DEPENDENCY_INVENTORY.md](VENUE_DEPENDENCY_INVENTORY.md) | Every 1inch / Aqua / SwapVM / Uniswap v4 / Permit2 dependency, with path, classification and couplings. Includes a global removal manifest for B's shared PR, **not to be applied before D08** |
| 2. Legacy inventory | [LEGACY_INVENTORY_2026-11-16.md](LEGACY_INVENTORY_2026-11-16.md) and [raw JSON](legacy-inventory-2026-11-16.json) | Read-only snapshot at Sepolia block 12147718. 14 engines; 158 open positions (all held by the team or its seeded demo wallets); 91 events past close and unresolved; owner-controlled operations; what D08 must decide |
| 3. D02 pricing examples | [D02_PRICING_EXAMPLES.md](D02_PRICING_EXAMPLES.md) | Quantity-priced binary LMSR from an independent reference: singles, budget orders, equal-quantity bundles (0 / x / 2x / 3x), mixed prices, rounding, dust, Void and changed quotes |
| 4. D03 backing simulation | [D03_BACKING_SIMULATION.md](D03_BACKING_SIMULATION.md) | Depth b versus price impact and house backing; three reserve options; seeded season simulation |
| **3 (hybrid). D02 joint mechanism** | [D02_JOINT_MECHANISM_REPORT.md](D02_JOINT_MECHANISM_REPORT.md) | **Current D02 evidence.** Bounded full-joint LMSR versus LOPMM on identical priors, vectors and flow; parity-checked against `lopmm-core`; recommends full-joint LMSR (at most 3 events per book) |
| 5. Core contract proposal | [PROPOSED_CORE_CONTRACT.md](PROPOSED_CORE_CONTRACT.md) | Units, pure pricing interface, state machine, quote/receipt, ledger, ports, lock order, jobs and migration sketch for the joint freeze |

## Reproducing the economics

```sh
cd docs/consumer/engineer-a/economics
python3 reference.py     # self-test of the independent reference
python3 d02_examples.py  # writes d02-examples.json and d02-examples.generated.md
python3 d03_simulate.py  # writes d03-simulation.json and d03-simulation.generated.md (about 8 s)
python3 joint_reference.py && python3 d02_joint_benchmark.py  # hybrid D02 benchmark (about 8 s)
node lopmm_parity_check.mjs  # Python LOPMM model vs packages/lopmm-core (needs its dist build)
```

Standard-library Python only; no repository package is imported (the parity check alone reads `packages/lopmm-core/dist`). This is a disposable A0 spike. The production pricing package (`packages/prediction-core`) waits for the D01–D07 freeze and must reproduce these fixtures as golden tests.
