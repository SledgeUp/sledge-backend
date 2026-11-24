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
