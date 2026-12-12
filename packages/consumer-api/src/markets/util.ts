// Engineer A: helpers shared by the Solana pool and parlay routes.
import { ConsumerError } from "@vertigo/consumer-contracts";
import type { Tx } from "../db";

export const fail = (
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
  extra?: ConstructorParameters<typeof ConsumerError>[2],
): never => {
  throw new ConsumerError(code, message, extra);
};
export const iso = (unix: number) => new Date(unix * 1000).toISOString();

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Base58 for transaction signatures (64 bytes); public keys use PublicKey#toBase58. */
export function base58(bytes: Uint8Array): string {
  let value = BigInt("0x" + (Buffer.from(bytes).toString("hex") || "0"));
  let out = "";
  while (value > 0n) {
    out = B58[Number(value % 58n)] + out;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte) break;
    out = "1" + out;
  }
  return out;
}
export const short = (a: string) => a.slice(0, 4) + "…" + a.slice(-4);
export const groupBytes = (uuid: string) => Uint8Array.from(Buffer.from(uuid.replace(/-/g, ""), "hex"));
export const newNonce = () => (BigInt(Date.now()) << 12n) | BigInt(Math.floor(Math.random() * 4096));

/** Wallet -> display name for members of the group (others show a short address). */
export async function walletLabels(db: Tx, groupId: string, network: string): Promise<Map<string, { name: string; userId: string }>> {
  const rows = (
    await db.query<{ address: string; display_name: string; user_id: string }>(
      `SELECT w.address, u.display_name, u.id AS user_id FROM consumer.wallet_links w
       JOIN consumer.users u ON u.id=w.user_id
       JOIN consumer.memberships m ON m.user_id=w.user_id AND m.group_id=$1 AND m.active
       WHERE w.namespace='solana' AND w.network=$2 AND NOT w.revoked`,
      [groupId, network],
    )
  ).rows;
  return new Map(rows.map((r) => [r.address, { name: r.display_name, userId: r.user_id }]));
}

/** The actor's linked Solana wallets on this network. */
export async function myWallets(db: Tx, userId: string, network: string): Promise<Set<string>> {
  const rows = await db.query<{ address: string }>(
    `SELECT address FROM consumer.wallet_links WHERE user_id=$1 AND namespace='solana' AND network=$2 AND NOT revoked`,
    [userId, network],
  );
  return new Set(rows.rows.map((r) => r.address));
}
