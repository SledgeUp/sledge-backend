import { z } from "zod";

// Chain-qualified wallet references. Address formats are adapter-specific: EVM hex (Base
// Sepolia) and Solana base58 (devnet, or localnet for development).
export const evmAccountRef = z
  .object({
    namespace: z.literal("eip155"),
    network: z.literal("84532"),
    address: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
  })
  .strict();
export const solanaAccountRef = z
  .object({
    namespace: z.literal("solana"),
    network: z.enum(["devnet", "localnet"]),
    address: z.string().regex(/^[1-9A-HJ-NP-Za-km-z]{32,44}$/),
  })
  .strict();
export const accountRef = z.discriminatedUnion("namespace", [
  evmAccountRef,
  solanaAccountRef,
]);
