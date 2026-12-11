import type { ApiErrorBody, ApiErrorDetails, ApiErrorReason } from "./operations";
import { z } from "zod";
export * from "./practice";
export * from "./parlay";
export * from "./care";
export * from "./economics";
export * from "./markets";
export * from "./chat";
export * from "./resolution";

// Candidate B-owned social boundary; the joint financial contract is not frozen.
export const socialVersion = "b1-social-0.1" as const;
export const id = z.string().uuid();
export const name = z.string().trim().min(2).max(80);
export const description = z.string().trim().max(500);
export const profileInput = z.object({ displayName: name }).strict();
export const groupInput = z
  .object({
    name,
    description: description.default(""),
    visibility: z.enum(["public", "private"]),
  })
  .strict();
export const groupEdit = groupInput.extend({
  version: z.number().int().positive(),
});
export const inviteInput = z
  .object({
    hours: z.number().int().min(1).max(168).default(24),
    maxUses: z.number().int().min(1).max(50).default(1),
  })
  .strict();
export const inviteToken = z.string().regex(/^[A-Za-z0-9_-]{43}$/);
export const roleInput = z
  .object({ role: z.enum(["host", "member"]), reason:z.string().trim().min(3).max(500).optional() })
  .strict();
export const roomInput = z
  .object({ name, description: description.default("") })
  .strict();
export const teamInput = z.object({ name }).strict();
export const teamMemberInput = z
  .object({ userId: id, version: z.number().int().positive() })
  .strict();
import { accountRef } from "./accounts";
export { accountRef, evmAccountRef, solanaAccountRef } from "./accounts";
export const walletChallengeInput = accountRef;
export const walletVerifyInput = z
  .object({
    challengeId: id,
    // EVM: 65-byte hex signature. Solana: 64-byte ed25519 signature in base58.
    signature: z
      .string()
      .regex(/^(0x[0-9a-fA-F]{130}|[1-9A-HJ-NP-Za-km-z]{64,90})$/),
  })
  .strict();
export const draftPick = z
  .object({
    sourceId: z.string().min(1).max(100),
    marketId: z.string().min(1).max(100),
    criteriaVersion: z.string().min(1).max(100),
    outcomeId: z.enum(["yes", "no"]),
  })
  .strict();
export const draftInput = z.object({ groupId: id, name }).strict();
export const draftRevisionInput = z
  .object({
    revision: z.number().int().positive(),
    picks: z.array(draftPick).max(32),
  })
  .strict()
  .superRefine(({ picks }, ctx) => {
    if (
      new Set(picks.map((p) => JSON.stringify([p.sourceId, p.marketId])))
        .size !== picks.length
    )
      ctx.addIssue({
        code: "custom",
        message: "Each market may appear only once.",
      });
  });
export type Role = "owner" | "host" | "member";
export type Principal = { userId: string; sessionId: string };
export type Member = { userId: string; displayName: string; role: Role; username?: string | null; avatar?: string | null };
export type Group = {
  id: string;
  name: string;
  description: string;
  visibility: "public" | "private";
  version: number;
  role: Role | null;
};
export type Room = {
  id: string;
  name: string;
  description: string;
  version: number;
};
export type Team = {
  id: string;
  name: string;
  version: number;
  userIds: string[];
};
export type GroupDetail = Group & {
  members: Member[];
  rooms: Room[];
  teams: Team[];
};
export type Profile = { id: string; displayName: string };
export type WalletLink = z.infer<typeof accountRef> & { id: string };
export const catalogItem = z
  .object({
    id: z.string().min(1).max(100),
    sourceId: z.string().min(1).max(100),
    sourceLabel: z.string().min(1).max(100),
    sourceUrl: z
      .string()
      .url()
      .refine((v) => v.startsWith("https://"))
      .optional(),
    criteriaVersion: z.string().min(1).max(100),
    title: z.string().min(1).max(300),
    category: z.string().min(1).max(80),
    description: z.string().max(4000),
    status: z.enum(["open", "closed"]),
    provenance: z.enum(["fixture", "provider", "native"]),
    closeAt: z.string().datetime(),
  })
  .strict();
export const catalogSchema = z
  .object({
    items: z.array(catalogItem).max(500),
    provenance: z.enum(["fixture", "live"]),
    freshness: z.enum(["fixture", "fresh", "stale"]),
    asOf: z.string().datetime(),
    executionEnabled: z.literal(false),
  })
  .strict()
  .superRefine((catalog, ctx) => {
    const fixture = catalog.provenance === "fixture";
    if (
      fixture !== (catalog.freshness === "fixture") ||
      catalog.items.some((item) => fixture !== (item.provenance === "fixture"))
    )
      ctx.addIssue({
        code: "custom",
        message: "Fixture and live catalog provenance must be separate.",
      });
  });
export type CatalogItem = z.infer<typeof catalogItem>;
export type Catalog = z.infer<typeof catalogSchema>;
export type DraftPick = z.infer<typeof draftPick> & { contributorId: string };
export type Draft = {
  id: string;
  groupId: string;
  name: string;
  revision: number;
  digest: string;
  picks: DraftPick[];
  ownerId: string;
  collaboratorIds: string[];
};
export type ApiErrorCode =
  | "AUTH_REQUIRED"
  | "FORBIDDEN"
  | "NOT_FOUND"
  | "INVALID_INPUT"
  | "CONFLICT"
  | "EXPIRED"
  | "RATE_LIMIT"
  | "UNAVAILABLE"
  | "INTERNAL";
export type Envelope<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiErrorBody };
/**
 * Thrown by `request()` for every error envelope, and by the API to produce one. `reason` is the
 * stable sub-code screens branch on (see ApiErrorReason); `details` carries data for it, such as
 * the pending transaction for PREVIOUS_PENDING. Show `message` for everything else.
 */
export class ConsumerError extends Error {
  readonly reason?: ApiErrorReason;
  readonly details?: ApiErrorDetails;
  constructor(
    public code: ApiErrorCode,
    message: string,
    extra: { reason?: ApiErrorReason; details?: ApiErrorDetails } = {},
  ) {
    super(message);
    if (extra.reason) this.reason = extra.reason;
    if (extra.details) this.details = extra.details;
  }
  /** The envelope body for this error; `reason` and `details` only when set. */
  toBody(): ApiErrorBody {
    return {
      code: this.code,
      message: this.message,
      ...(this.reason ? { reason: this.reason } : {}),
      ...(this.details ? { details: this.details } : {}),
    };
  }
}
// The frontend and backend are hosted separately: the browser sends its Supabase access token
// as a Bearer header to the configured API origin. Same-origin relative calls remain the default.
let apiBase = "";
let tokenProvider: (() => Promise<string | null>) | null = null;
export function configureRequest(options: { baseUrl?: string; getToken?: () => Promise<string | null> }) {
  apiBase = (options.baseUrl ?? "").replace(/\/$/, "");
  tokenProvider = options.getToken ?? null;
}
export async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const token = tokenProvider ? await tokenProvider().catch(() => null) : null;
  const response = await fetch(apiBase + "/api/v1" + path, {
    ...init,
    credentials: apiBase ? "omit" : "same-origin",
    cache: "no-store",
    headers: {
      "Content-Type": "application/json",
      ...(token ? { Authorization: "Bearer " + token } : {}),
      ...init?.headers,
    },
  });
  let body: Envelope<T>;
  try {
    body = (await response.json()) as Envelope<T>;
  } catch {
    throw new ConsumerError(
      "UNAVAILABLE",
      "The service could not be reached. Try again.",
    );
  }
  if (!body.ok)
    throw new ConsumerError(body.error.code, body.error.message, {
      reason: body.error.reason,
      details: body.error.details,
    });
  return body.data;
}

export * from "./shared-parlays";

export * from "./matchdays";

export * from "./activity";
export * from "./community";
export * from "./matchday-participation";
export * from "./matchday-competitions";
export * from "./operations";
export * as operationsFixtures from "./operations-fixtures";
