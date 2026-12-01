/**
 * Devnet smoke test of the Sledge program through the consumer-api Solana adapter: fresh wallets
 * with zero SOL create a pool, stake both sides (relayer pays fees; first stake mints test USDC),
 * the creator proposes, and the keeper finalizes and pays out. About two minutes.
 *
 *   RPC=https://api.devnet.solana.com MINT=<test USDC> RELAYER_KEYPAIR=~/.config/sledge/relayer.json \
 *   pnpm exec tsx scripts/devnet-smoke.ts
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { Keypair, Transaction } from "@solana/web3.js";
import { solanaMarkets } from "../packages/consumer-api/src/markets";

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
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const log = (s: string) => console.log(new Date().toISOString().slice(11, 19), s);

async function userSigns(b64: string, signer: Keypair) {
  const tx = Transaction.from(Buffer.from(b64, "base64"));
  tx.partialSign(signer);
  const sig = await chain.connection.sendRawTransaction(tx.serialize());
  await chain.connection.confirmTransaction(sig, "confirmed");
  return sig;
}

async function main() {
  const [host, ana, ben] = [Keypair.generate(), Keypair.generate(), Keypair.generate()];
  const nonce = BigInt(Date.now());
  const closeAt = Math.floor(Date.now() / 1000) + 75;
  const pool = chain.pda.pool(host.publicKey, nonce);
  log(`creating pool ${pool.toBase58()}`);
  const created = await userSigns(
    await chain.sponsored([
      await chain.createPool({
        creator: host.publicKey,
        resolver: host.publicKey,
        nonce,
        kind: "live",
        question: "Devnet smoke: 10+ runs this over?",
        groupId: new Uint8Array(16),
        closeAt,
        objectionSecs: 30,
        resolveWindowSecs: 600,
        minStake: 1_000_000n,
        maxStake: 100_000_000n,
      }),
    ]),
    host,
  );
  log(`created: ${chain.explorer("tx", created)}`);
  for (const [who, side, amount] of [[ana, 0, 12_000_000n], [ben, 1, 8_000_000n]] as const) {
    const ixs = [...(await chain.faucetTopUp(who.publicKey, amount)), await chain.stake(pool, who.publicKey, side, amount)];
    const sig = await userSigns(await chain.sponsored(ixs), who);
    log(`staked ${side === 0 ? "YES" : "NO"} ${amount / 1_000_000n}: ${chain.explorer("tx", sig)}`);
  }
  log(`users hold SOL: ana=${await chain.connection.getBalance(ana.publicKey)} ben=${await chain.connection.getBalance(ben.publicKey)} (fees paid by relayer)`);
  while (Date.now() / 1000 < closeAt + 3) await sleep(2000);
  const proposed = await userSigns(await chain.sponsored([await chain.propose(pool, host.publicKey, "yes")]), host);
  log(`proposed YES: ${chain.explorer("tx", proposed)}`);
  await sleep(34_000);
  const keeper = await markets.keeper();
  log(`keeper: ${JSON.stringify(keeper)}`);
  const [a, b] = [await chain.balance(ana.publicKey), await chain.balance(ben.publicKey)];
  log(`balances: ana=${a} ben=${b}`);
  if (a !== 58_000_000n || b !== 42_000_000n) throw new Error("unexpected balances");
  log(`DEVNET SMOKE OK · pool ${chain.explorer("address", pool.toBase58())}`);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
