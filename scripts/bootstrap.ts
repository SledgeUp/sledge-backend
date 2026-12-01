/**
 * One-time cluster setup for the Sledge program. It creates the test-USDC mint, with the relayer
 * as mint authority so the backend can run the faucet, and then initialises the program config.
 * Safe to re-run: when the config already exists it just prints the values.
 *
 *   RPC=https://api.devnet.solana.com ADMIN_KEYPAIR=~/.config/solana/id.json \
 *   RELAYER_KEYPAIR=~/.config/sledge/relayer.json pnpm bootstrap
 *
 * Optional overrides: PROGRAM_ID, MINT (reuse an existing mint), TREASURY, ARBITER.
 */
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { createMint } from "@solana/spl-token";
import { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } from "@solana/web3.js";
import { solanaChain } from "../packages/consumer-api/src/markets/solana/chain";

const path = (p: string) => p.replace(/^~/, homedir());
const load = (p: string) => Keypair.fromSecretKey(Uint8Array.from(JSON.parse(readFileSync(path(p), "utf8"))));

async function main() {
  const rpc = process.env.RPC ?? "http://127.0.0.1:8899";
  const cluster = rpc.includes("devnet") ? "devnet" : "localnet";
  const programId = process.env.PROGRAM_ID ?? "6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3";
  const relayerPath = process.env.RELAYER_KEYPAIR ?? "~/.config/sledge/relayer.json";
  const admin = load(process.env.ADMIN_KEYPAIR ?? "~/.config/solana/id.json");
  const relayer = load(relayerPath);
  const treasury = new PublicKey(process.env.TREASURY ?? admin.publicKey);
  const arbiter = new PublicKey(process.env.ARBITER ?? admin.publicKey);

  const connection = new Connection(rpc, "confirmed");
  if (!(await connection.getAccountInfo(new PublicKey(programId)))) throw new Error(`Program ${programId} is not deployed on ${rpc}`);

  // The adapter needs a mint to construct; a placeholder is fine for reading the config.
  const probe = solanaChain({ rpcUrl: rpc, cluster, programId, mint: PublicKey.default.toBase58(), relayerSecret: readFileSync(path(relayerPath), "utf8"), appOrigin: "http://localhost" });
  const configAddress = probe.pda.config();
  const existing = await probe.program.account.config.fetchNullable(configAddress);

  let mint: PublicKey;
  if (existing) {
    mint = existing.mint;
    console.log(`config already initialised: ${configAddress.toBase58()}`);
  } else {
    mint = process.env.MINT ? new PublicKey(process.env.MINT) : await createMint(connection, admin, relayer.publicKey, null, 6);
    console.log(`test USDC mint: ${mint.toBase58()} (mint authority ${relayer.publicKey.toBase58()})`);
    const ix = await probe.program.methods
      .initializeConfig(arbiter, treasury)
      .accountsStrict({ admin: admin.publicKey, config: configAddress, mint, systemProgram: SystemProgram.programId })
      .instruction();
    const sig = await sendAndConfirmTransaction(connection, new Transaction().add(ix), [admin]);
    console.log(`config initialised: ${probe.explorer("tx", sig)}`);
  }

  console.log("\n# backend (packages/server/.env.local)");
  console.log(`SOLANA_CLUSTER=${cluster}`);
  console.log(`SOLANA_RPC_URL=${rpc}`);
  console.log(`SLEDGE_PROGRAM_ID=${programId}`);
  console.log(`SLEDGE_MINT=${mint.toBase58()}`);
  console.log("\n# frontend (.env.local)");
  console.log(`NEXT_PUBLIC_SOLANA_CLUSTER=${cluster}`);
  console.log(`NEXT_PUBLIC_SOLANA_RPC_URL=${rpc}`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
