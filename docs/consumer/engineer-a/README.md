# Engineer A — prior discovery outputs and legacy inventory

**Status updated 22 November 2026.** These are the merged A0 outputs for the 16/17 November consumer iterations. The founder approved a revised [community marketplace direction](../../VERTIGO_CONSUMER_PRODUCT_BUILD_PLAN.md) on 22 November. The current product is participant-funded custom pools, venue-executed supported parlays and prediction competitions. No proprietary market-maker math is a launch dependency. Read the [active A brief](../ENGINEER_A.md) and [decision log](../DECISION_LOG.md) for NEW C0 work.

**Do not use the old D02/D03 or core proposal as active product instructions or golden tests.** Definitions, round numbers and links reflect earlier plans. Source code, data, examples and findings are kept as reproducible research. Useful accounting, transaction, access and numeric lessons may be reused after review. No decision is closed by the archived work.

| Prior A0 item | Document | Current treatment |
|---|---|---|
| Venue dependencies | [VENUE_DEPENDENCY_INVENTORY.md](VENUE_DEPENDENCY_INVENTORY.md) | **Relevant to D08 and isolation.** Dependency list and global removal manifest, not authorization to apply |
| Legacy inventory | [LEGACY_INVENTORY_2026-11-16.md](LEGACY_INVENTORY_2026-11-16.md) and [raw JSON](legacy-inventory-2026-11-16.json) | **Relevant historical snapshot.** Sepolia block 12147718; 14 engines, 158 open positions, 91 unresolved events past close; refresh before retirement |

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

## C0 deliverables (1 December 2026, for joint review)

| Deliverable | Document |
|---|---|
| Pool, competition and joint-ticket economics; proposed v0.1 defaults | [c0/C0_ECONOMICS.md](c0/C0_ECONOMICS.md) |
| Exact reference calculator and golden fixtures (`a-c0-economics-0.1`) | [c0/economics/c0_reference.py](c0/economics/c0_reference.py), [c0-fixtures.json](c0/economics/c0-fixtures.json) |
| Venue research, capability matrix and joint-ownership verdict | [c0/C0_VENUES.md](c0/C0_VENUES.md) |
| Funding, custody, ownership, ledger, persistence, lock order, jobs | [c0/C0_ARCHITECTURE.md](c0/C0_ARCHITECTURE.md) |
| Typed interface proposal for `consumer-contracts` | [c0/proposed-economics.ts](c0/proposed-economics.ts) |
| Consumer legacy-exclusion check (for consumer CI) | [c0/check-consumer-isolation.mjs](c0/check-consumer-isolation.mjs) |

```sh
python3 -I docs/consumer/engineer-a/c0/economics/c0_reference.py --check
node_modules/.bin/tsc -p docs/consumer/engineer-a/c0
node docs/consumer/engineer-a/c0/check-consumer-isolation.mjs
```

Next: freeze C0 with B, then C1 (`prediction-core` reproducing the fixtures, `market_*` ledger migrations, sandbox grants, catalog ingestion, job drain). See [team checkpoints](../TEAM_BUILD_PLAN.md).

## C1–C4 handoff (1 December 2026)

[A_HANDOFF.md](A_HANDOFF.md) covers what is built and what is gated, the route map, how to mount it, how it replaces B's practice adapter, the evidence and the limits. Code lives in `packages/prediction-core` and `packages/consumer-api/src/economics/`.
