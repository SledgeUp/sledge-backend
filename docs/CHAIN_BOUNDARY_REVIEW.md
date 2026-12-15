# Settlement reference and chain boundary review (A's half)

Owner: A. 15 Dec 2026. B owns the Base adapter spike; the Base rows below are what the shared contract requires of it, not evidence from a Base run (none exists yet).

## 1. Does the reference bind what it should?

`SettlementReference` (`consumer-contracts/src/operations.ts`) carries chain, network, deployment, kind, market, ticket, collateral (token, symbol, decimals) and rules.

| Field | Solana: where it is fixed at issue | Finding |
|---|---|---|
| chain, network | `market_pools.chain/cluster`, `chain_transactions.network` | OK |
| deployment | `market_pools.program_id`, `market_parlays.program_id`, `chain_transactions.deployment`, `settlement_records.deployment` | **Fixed in this PR.** The host queue built it from the live program id, so after a redeploy an old market would have shown the new program. It now reads the market's stored `program_id`. |
| market, ticket | pool/contest address, parlay entry | OK |
| collateral token | `chain_transactions.mint`, `settlement_records.mint` | Markets don't store the mint; the host queue uses the live mint. Same latent issue, harmless while one mint exists. |
| decimals, symbol | hard-coded `6` and `USDC` where the reference is built | Latent: must become a stored column before any second collateral. |
| rules | `pool:v1`, `parlay:v1:<legsHash>` on operations and settlement rows | Host queue derives it by kind. OK while there is one rules version. |

Consequence for a redeploy: the keeper only cranks markets whose `program_id` equals the live one (`markets/index.ts`, settlement backfill). Markets issued under an older program keep their reference but are **not** cranked by the new deployment. Keep the old program (and an API build that knows it) running until its markets are final and paid, or migrate explicitly.

## 2. What differs on Base (requirements for B's adapter)

| Topic | Solana (built) | Base Sepolia (must hold) |
|---|---|---|
| Operation id | Sledge `operationId`, the key on every chain | Same `operationId`; the Base adapter keeps it |
| Signing | Relayer signs first as fee payer, so the signature is known at prepare and the server recovers a receipt without the browser | The wallet submits; the tx hash exists only afterwards. `signature` is null until then, so recovery needs the client (or event scanning by `operationId`) to supply the hash |
| Idempotency | Same signature, one receipt (rehearsed: repeated sync) | Key on tx hash plus log index, never the hash alone |
| Finality | `confirmed` commitment, seconds; abandoned transactions expire with the blockhash | Reorgs are possible before finalization; do not record a payout as final on one confirmation; an unmined tx has no blockhash expiry, so the adapter needs its own timeout and nonce handling |
| Disputes | On-chain objection window per market, arbiter key, timeout | Not specified yet. The engine in `sledge-evm` is the older LP-AMM design (Sepolia), not this pool/parlay model |
| Pause | Per-network entry pause with audit log; payouts and refunds keep running | Pause must be per network and must not block claims |
| Collateral | USDC, 6 decimals | Address and decimals come from the reference, never a constant |

## 3. Decisions needed from B

1. Base dispute model: reuse objection window and arbiter, or none for the pilot.
2. How the app learns a Base tx hash after the wallet submits (client POST, as the Solana receipts route, or log scanning).
3. Base Sepolia payout and refund evidence, once the spike runs: signatures, balance changes, and whether finality waits are visible in the UI.

Existing markets keep their original reference.
