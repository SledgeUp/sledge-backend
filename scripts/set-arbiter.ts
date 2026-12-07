/**
 * Points the Sledge program's config.arbiter at a dedicated arbiter key, which the backend uses to
 * settle disputed pools (ARBITER_SECRET). update_config rewrites treasury and paused too, so both
 * are read from the current config and passed back unchanged. Creates the arbiter key if missing.
 *
 *   RPC=https://api.devnet.solana.com ADMIN_KEYPAIR=~/.config/solana/id.json \
 *   ARBITER_KEYPAIR=~/.config/sledge/arbiter.json pnpm set:arbiter
 */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  Connection,
  Keypair,
  Transaction,
  sendAndConfirmTransaction,
} from "@solana/web3.js";
import { solanaChain } from "../packages/consumer-api/src/markets/solana/chain";

const path = (p: string) => p.replace(/^~/, homedir());
const load = (p: string) =>
  Keypair.fromSecretKey(
    Uint8Array.from(JSON.parse(readFileSync(path(p), "utf8"))),
  );

async function main() {
  const rpc = process.env.RPC ?? "https://api.devnet.solana.com";
  const programId =
    process.env.PROGRAM_ID ?? "6r2eQFQed2DD9PzfgQ3cf5SUkQC5JS4tsfgLw1xkaQR3";
  const admin = load(process.env.ADMIN_KEYPAIR ?? "~/.config/solana/id.json");
  const arbiterPath = path(
    process.env.ARBITER_KEYPAIR ?? "~/.config/sledge/arbiter.json",
  );
  if (!existsSync(arbiterPath)) {
    writeFileSync(
      arbiterPath,
      JSON.stringify(Array.from(Keypair.generate().secretKey)),
      { mode: 0o600 },
    );
    console.log(`Created a new arbiter key at ${arbiterPath}`);
  }
  const arbiter = load(arbiterPath);
  const chain = solanaChain({
    rpcUrl: rpc,
    cluster: rpc.includes("devnet") ? "devnet" : "localnet",
    programId,
    mint: Keypair.generate().publicKey.toBase58(),
    relayerSecret: JSON.stringify(Array.from(admin.secretKey)),
    appOrigin: "http://localhost",
  });
  const config = await chain.program.account.config.fetch(chain.pda.config());
  if (!config.admin.equals(admin.publicKey))
    throw new Error(
      `ADMIN_KEYPAIR is not the config admin (${config.admin.toBase58()}).`,
    );
  if (config.arbiter.equals(arbiter.publicKey)) {
    console.log(`Arbiter already set: ${arbiter.publicKey.toBase58()}`);
    return;
  }
  const ix = await chain.program.methods
    .updateConfig(arbiter.publicKey, config.treasury, config.paused)
    .accountsStrict({ admin: admin.publicKey, config: chain.pda.config() })
    .instruction();
  const connection = new Connection(rpc, "confirmed");
  const sig = await sendAndConfirmTransaction(
    connection,
    new Transaction().add(ix),
    [admin],
  );
  console.log(
    `Arbiter ${config.arbiter.toBase58()} -> ${arbiter.publicKey.toBase58()} (treasury and paused unchanged): ${sig}`,
  );
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
