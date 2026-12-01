import { ConsumerError } from "@vertigo/consumer-contracts";
import { verifyMessage, type Hex } from "viem";

// Chain-specific proof/canonicalization lives in an adapter, not the social service.
export type ChainAccount = {
  namespace: string;
  network: string;
  address: string;
};
export interface WalletProofAdapter {
  normalize(account: ChainAccount): ChainAccount;
  verify(
    proof: ChainAccount & { message: string; signature: string },
  ): Promise<boolean>;
}
export const baseEoaProof: WalletProofAdapter = {
  normalize(account) {
    if (
      account.namespace !== "eip155" ||
      account.network !== "84532" ||
      !/^0x[0-9a-fA-F]{40}$/.test(account.address)
    )
      throw new ConsumerError(
        "INVALID_INPUT",
        "Only Base Sepolia EOA wallet linking is supported.",
      );
    return { ...account, address: account.address.toLowerCase() };
  },
  async verify(proof) {
    try {
      const account = this.normalize(proof);
      return await verifyMessage({
        address: account.address as Hex,
        message: proof.message,
        signature: proof.signature as Hex,
      });
    } catch {
      return false;
    }
  },
};

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
/** Minimal base58 decoder (Bitcoin alphabet, as used by Solana). */
export function base58Decode(text: string): Uint8Array {
  let n = 0n;
  for (const ch of text) {
    const i = B58.indexOf(ch);
    if (i < 0) throw new Error("Invalid base58.");
    n = n * 58n + BigInt(i);
  }
  const bytes: number[] = [];
  while (n > 0n) {
    bytes.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  for (const ch of text) {
    if (ch !== "1") break;
    bytes.unshift(0);
  }
  return Uint8Array.from(bytes);
}

const SOLANA_NETWORKS = new Set(["devnet", "localnet"]);
// SubjectPublicKeyInfo prefix for a raw 32-byte Ed25519 public key.
const ED25519_SPKI = Buffer.from("302a300506032b6570032100", "hex");

/** Solana wallet ownership: an ed25519 signature over the challenge text. Addresses are case-sensitive. */
export const solanaProof: WalletProofAdapter = {
  normalize(account) {
    if (
      account.namespace !== "solana" ||
      !SOLANA_NETWORKS.has(account.network) ||
      !/^[1-9A-HJ-NP-Za-km-z]{32,44}$/.test(account.address)
    )
      throw new ConsumerError("INVALID_INPUT", "Only Solana devnet wallet linking is supported.");
    if (base58Decode(account.address).length !== 32)
      throw new ConsumerError("INVALID_INPUT", "Not a Solana address.");
    return { ...account };
  },
  async verify(proof) {
    try {
      const account = this.normalize(proof);
      const { createPublicKey, verify } = await import("node:crypto");
      const key = createPublicKey({
        key: Buffer.concat([ED25519_SPKI, Buffer.from(base58Decode(account.address))]),
        format: "der",
        type: "spki",
      });
      const signature = base58Decode(proof.signature);
      if (signature.length !== 64) return false;
      return verify(null, Buffer.from(proof.message, "utf8"), key, Buffer.from(signature));
    } catch {
      return false;
    }
  },
};

/** Routes each account to the adapter for its chain namespace. */
export const chainProof: WalletProofAdapter = {
  normalize(account) {
    return account.namespace === "solana" ? solanaProof.normalize(account) : baseEoaProof.normalize(account);
  },
  verify(proof) {
    return proof.namespace === "solana" ? solanaProof.verify(proof) : baseEoaProof.verify(proof);
  },
};
