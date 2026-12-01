import { generateKeyPairSync, sign } from "node:crypto";
import { describe, expect, it } from "vitest";
import { base58Decode, chainProof, solanaProof } from "./wallet-proof";

const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}
function solanaWallet() {
  const { publicKey, privateKey } = generateKeyPairSync("ed25519");
  const raw = publicKey.export({ format: "der", type: "spki" }).subarray(-32);
  return { address: base58Encode(raw), privateKey };
}

describe("Solana wallet proof", () => {
  it("round-trips base58", () => {
    const bytes = Uint8Array.from([0, 0, 1, 2, 250, 255]);
    expect(base58Decode(base58Encode(bytes))).toEqual(bytes);
  });

  it("accepts an ed25519 signature over the challenge and rejects tampering", async () => {
    const w = solanaWallet();
    const message = "Vertigo: prove ownership of a funding wallet.\nChallenge: 1";
    const signature = base58Encode(sign(null, Buffer.from(message), w.privateKey));
    const proof = { namespace: "solana", network: "devnet", address: w.address, message, signature };
    expect(await solanaProof.verify(proof)).toBe(true);
    expect(await chainProof.verify(proof)).toBe(true);
    expect(await solanaProof.verify({ ...proof, message: message + "!" })).toBe(false);
    expect(await solanaProof.verify({ ...proof, address: solanaWallet().address })).toBe(false);
  });

  it("keeps base58 case and rejects other networks", () => {
    const w = solanaWallet();
    expect(solanaProof.normalize({ namespace: "solana", network: "devnet", address: w.address }).address).toBe(w.address);
    expect(() => solanaProof.normalize({ namespace: "solana", network: "mainnet", address: w.address })).toThrow();
    expect(() => solanaProof.normalize({ namespace: "eip155", network: "84532", address: w.address })).toThrow();
  });

  it("routes EVM accounts to the Base adapter", () => {
    const evm = "0x" + "Ab".repeat(20);
    expect(chainProof.normalize({ namespace: "eip155", network: "84532", address: evm }).address).toBe(evm.toLowerCase());
  });
});
