# Engineer A — prior discovery outputs and legacy inventory

**Status updated 22 November 2026.** These are the merged A0 outputs for the 16/17 November consumer iterations. The founder approved a revised [community marketplace direction](../../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) on 22 November. The current product is participant-funded custom pools, venue-executed supported parlays and prediction competitions. No proprietary market-maker math is a launch dependency. Read the [active A brief](../ENGINEER_A.md) and [decision log](../DECISION_LOG.md) for NEW C0 work.

**Do not use the old D02/D03 or core proposal as active product instructions or golden tests.** Definitions, round numbers and links reflect earlier plans. Source code, data, examples and findings are kept as reproducible research. Useful accounting, transaction, access and numeric lessons may be reused after review. No decision is closed by the archived work.

| Prior A0 item | Document | Current treatment |
|---|---|---|
| Venue dependencies | [VENUE_DEPENDENCY_INVENTORY.md](VENUE_DEPENDENCY_INVENTORY.md) | **Relevant to D08 and isolation.** Dependency list and global removal manifest, not authorization to apply |
| Legacy inventory | [LEGACY_INVENTORY_2026-11-16.md](LEGACY_INVENTORY_2026-11-16.md) and [raw JSON](legacy-inventory-2026-11-16.json) | **Relevant historical snapshot.** Sepolia block 12147718; 14 engines, 158 open positions, 91 unresolved events past close; refresh before retirement |
| Independent pricing examples | [D02_PRICING_EXAMPLES.md](D02_PRICING_EXAMPLES.md) | Archived control baseline |
| Backing simulation | [D03_BACKING_SIMULATION.md](D03_BACKING_SIMULATION.md) | Archived platform-backed points simulation, not MVP funding policy |
| Joint mechanism comparison (21 Nov) | [D02_JOINT_MECHANISM_REPORT.md](D02_JOINT_MECHANISM_REPORT.md) | Archived benchmark comparing bounded full-joint LMSR and LOPMM; not a selected MVP mechanism |
| Core proposal | [PROPOSED_CORE_CONTRACT.md](PROPOSED_CORE_CONTRACT.md) | Archived old interfaces; accounting/idempotency/lock/job reasoning is reference only; see current shared contract |

## Reproducing the historical economics

```sh
cd docs/consumer/engineer-a/economics
python3 reference.py
python3 d02_examples.py
python3 d03_simulate.py
python3 joint_reference.py && python3 d02_joint_benchmark.py
node lopmm_parity_check.mjs
```

Standard-library Python; parity check reads `packages/lopmm-core/dist`. Some commands regenerate the archived fixture files. Do not turn them into current product tests or rename their historical output. No public transactions are necessary.

## Current next step

A owns C0 native pool and competition allocation examples, venue/ownership capability research, funding/ledger proposal and legacy preservation; B owns host/product discovery, platform/consent/privacy and World/ENS inventory. Jointly freeze the new contract at C0. See [team checkpoints](../TEAM_BUILD_PLAN.md).
