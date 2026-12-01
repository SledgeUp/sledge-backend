/**
 * Devnet smoke test of on-chain parlays through the consumer-api Solana adapter. Fresh wallets
 * with zero SOL; the relayer pays every fee and the first funding mints test USDC.
 *
 * Parlay 1 (perfect only, 3 legs, ticket 10): Maya and Rohan co-own a ticket (6/4) that hits
 *   every leg; Ali's solo ticket misses one. Maya and Rohan split the 20 pot 12/8.
 * Parlay 2 (perfect only): nobody hits every leg, so both tickets are refunded in full.
 *
 *   RPC=https://api.devnet.solana.com MINT=<test USDC> RELAYER_KEYPAIR=~/.config/sledge/relayer.json \
 *   pnpm smoke:parlay
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { Keypair, PublicKey, Transaction, type TransactionInstruction } from "@solana/web3.js";
import { parlayLegsHash } from "../packages/consumer-contracts/src/markets";
import { solanaMarkets } from "../packages/consumer-api/src/markets";
import { picksToMask, resultsToMasks, type Pick } from "../packages/consumer-api/src/markets/parlay-math";

const rpc = process.env.RPC ?? "https://api.devnet.solana.com";
const relayerSecret = readFileSync((process.env.RELAYER_KEYPAIR ?? "~/.config/sledge/relayer.json").replace(/^~/, homedir()), "utf8");
const markets = solanaMarkets({
  rpcUrl: rpc,
  cluster: "devnet",
  programId: process.env.PROGRAM_ID ?? "6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3",
  mint: process.env.MINT!,
  relayerSecret,
  appOrigin: "http://localhost:3200",
});
const { chain } = markets;
const USDC = 1_000_000n;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => console.log(new Date().toISOString().slice(11, 19), s);
const legs = [
  { question: "India beat Australia?", criteria: "Official match result" },
  { question: "Kohli scores 50+?", criteria: "Scorecard" },
  { question: "Total over 600 runs?", criteria: "Both innings combined" },
];

async function signs(ixs: TransactionInstruction[], signer: Keypair) {
  const tx = Transaction.from(Buffer.from(await chain.sponsored(ixs), "base64"));
  tx.partialSign(signer);
  const sig = await chain.connection.sendRawTransaction(tx.serialize());
  await chain.connection.confirmTransaction(sig, "confirmed");
  return sig;
}

async function createParlay(host: Keypair, nonce: bigint, closeAt: number) {
  const hash = await parlayLegsHash(legs);
  const ix = await chain.createContest({
    creator: host.publicKey,
    resolver: host.publicKey,
    nonce,
    title: "Smoke parlay " + nonce.toString().slice(-4),
    legsHash: Buffer.from(hash, "hex"),
    nLegs: legs.length,
    groupId: new Uint8Array(16),
    entryFee: 10n * USDC,
    perfectOnly: true,
    maxTeam: 5,
    minEntries: 1,
    closeAt,
    objectionSecs: 30,
    resolveWindowSecs: 600,
  });
  const sig = await signs([ix], host);
  const address = chain.pda.contest(host.publicKey, nonce);
  const [onChain] = await chain.readContests([address.toBase58()]);
  if (onChain?.legsHash !== hash) throw new Error("legs hash mismatch");
  log(`parlay ${address.toBase58()} created ${chain.explorer("tx", sig)} (legs hash verified)`);
  return address;
}

async function ticket(contest: PublicKey, leader: Keypair, picks: Pick[], co: { who: Keypair; share: bigint }[], share: bigint) {
  const entry = chain.pda.entry(contest, leader.publicKey);
  const members = [leader.publicKey, ...co.map((c) => c.who.publicKey)];
  const shares = [share, ...co.map((c) => c.share)];
  const sig = await signs(
    [
      ...(await chain.faucetTopUp(leader.publicKey, share)),
      await chain.createEntry(contest, leader.publicKey, "smoke", picksToMask(picks), members, shares),
      await chain.fundEntry(contest, entry, leader.publicKey),
    ],
    leader,
  );
  log(`ticket ${picks.join("/")} by ${leader.publicKey.toBase58().slice(0, 4)}: ${chain.explorer("tx", sig)}`);
  for (const c of co) {
    const s = await signs([...(await chain.faucetTopUp(c.who.publicKey, c.share)), await chain.fundEntry(contest, entry, c.who.publicKey)], c.who);
    log(`co-owner funded ${c.share / USDC}: ${chain.explorer("tx", s)}`);
  }
  return entry;
}

async function main() {
  const [host, maya, rohan, ali] = [Keypair.generate(), Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const closeAt = Math.floor(Date.now() / 1000) + 90;
  const nonce = BigInt(Date.now());
  const p1 = await createParlay(host, nonce, closeAt);
  const p2 = await createParlay(host, nonce + 1n, closeAt);

  const shared = await ticket(p1, maya, ["yes", "yes", "no"], [{ who: rohan, share: 4n * USDC }], 6n * USDC);
  const aliP1 = await ticket(p1, ali, ["yes", "no", "no"], [], 10n * USDC);
  await ticket(p2, maya, ["yes", "yes", "yes"], [], 10n * USDC);
  await ticket(p2, ali, ["no", "no", "no"], [], 10n * USDC);
  const lamports = await Promise.all([maya, rohan, ali].map((k) => chain.connection.getBalance(k.publicKey)));
  log(`users hold SOL: ${lamports.join(", ")} lamports (relayer paid everything)`);
  const [e1, e2] = await chain.readEntries(p1.toBase58()).then((es) => [es.find((e) => e.address === shared.toBase58()), es.find((e) => e.address === aliP1.toBase58())]);
  if (!e1?.locked || !e2?.locked) throw new Error("tickets did not lock");

  while (Date.now() / 1000 < closeAt + 2) await sleep(2000);
  const masks = resultsToMasks(["yes", "yes", "no"]);
  for (const p of [p1, p2]) {
    const sig = await signs([await chain.proposeResults(p, host.publicKey, masks.yes, masks.void)], host);
    log(`proposed YES/YES/NO for ${p.toBase58().slice(0, 6)}: ${chain.explorer("tx", sig)}`);
  }
  await sleep(33_000);
  for (let round = 0; round < 3; round++) {
    const r = await markets.keeper();
    log(`keeper: ${JSON.stringify(r)}`);
    const [c1, c2] = await chain.readContests([p1.toBase58(), p2.toBase58()]);
    if (c1?.swept && c2?.swept) break;
  }
  const [c1, c2] = await chain.readContests([p1.toBase58(), p2.toBase58()]);
  const [m, r, a] = await Promise.all([maya, rohan, ali].map((k) => chain.balance(k.publicKey)));
  log(`parlay 1: maxScore ${c1?.maxScore}, winners ${c1?.winners}, noWinner ${c1?.noWinner}; parlay 2: noWinner ${c2?.noWinner}`);
  log(`balances: maya=${m} rohan=${r} ali=${a}`);
  // Each wallet got 50 from the faucet. Parlay 1: Maya 6 -> 12, Rohan 4 -> 8, Ali loses 10.
  // Parlay 2 refunds Maya's and Ali's 10.
  const ok = m === 56n * USDC && r === 54n * USDC && a === 40n * USDC && c1?.winners === 1 && !c1.noWinner && c2?.noWinner && c1.swept && c2.swept;
  if (!ok) throw new Error("unexpected settlement");
  log(`DEVNET PARLAY SMOKE OK · ${chain.explorer("address", p1.toBase58())}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
