import { z } from "zod";
const uuid = z.string().uuid();
export const carePreferencesInput = z
  .object({
    onboardingDismissed: z.boolean().optional(),
    analyticsConsent: z.boolean().optional(),
    notifications: z.boolean().optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Choose a preference.");
export const careCaseInput = z
  .object({
    requestId: uuid,
    kind: z.enum(["support", "report", "closure"]),
    category: z.enum([
      "account",
      "access",
      "abuse",
      "spam",
      "misleading",
      "result",
      "receipt",
      "other",
      "deletion",
    ]),
    targetType: z.enum([
      "account",
      "group",
      "member",
      "round",
      "draft",
      "receipt",
    ]),
    targetId: uuid.nullable(),
    groupId: uuid.nullable(),
    details: z.string().trim().min(10).max(2000),
    shareWithHost: z.boolean(),
    confirmation: z.literal("REQUEST DELETION").optional(),
  })
  .strict()
  .superRefine((v, c) => {
    if (
      v.kind === "closure" &&
      (v.category !== "deletion" ||
        v.targetType !== "account" ||
        v.targetId ||
        v.groupId ||
        v.shareWithHost ||
        v.confirmation !== "REQUEST DELETION")
    )
      c.addIssue({
        code: "custom",
        message: "Confirm your account deletion request.",
      });
    if (v.kind !== "closure" && (v.category === "deletion" || v.confirmation))
      c.addIssue({
        code: "custom",
        message: "Use the deletion request workflow.",
      });
    if (
      v.targetType === "account"
        ? v.targetId !== null || v.groupId !== null
        : !v.targetId
    )
      c.addIssue({ code: "custom", message: "Select a valid target." });
    if (
      v.targetType === "receipt" &&
      (v.groupId !== null || v.kind !== "support")
    )
      c.addIssue({
        code: "custom",
        message: "Receipt help is private to you and support.",
      });
    if (
      ["group", "member", "round", "draft"].includes(v.targetType) &&
      !v.groupId
    )
      c.addIssue({
        code: "custom",
        message: "A group-scoped target requires a group.",
      });
    if (v.targetType === "group" && v.targetId !== v.groupId)
      c.addIssue({ code: "custom", message: "Group target does not match." });
    if (v.shareWithHost && (v.kind !== "report" || !v.groupId))
      c.addIssue({
        code: "custom",
        message: "Only group reports can be shared with hosts.",
      });
  });
export const careCaseAction = z
  .object({
    version: z.number().int().positive(),
    status: z.enum(["in-review", "resolved", "cancelled"]),
    note: z.string().trim().min(3).max(1000),
  })
  .strict();
export const pilotAssignmentInput = z
  .object({ userId: uuid, cohort: z.enum(["pilot", "internal", "none"]) })
  .strict();
export const moderationReasonInput = z
  .object({ reason: z.string().trim().min(3).max(500).optional() })
  .strict();
export type CareCaseInput = z.infer<typeof careCaseInput>;
export type CareCaseAction = z.infer<typeof careCaseAction>;
export type CarePreferencesInput = z.infer<typeof carePreferencesInput>;
export type CareSettings = {
  onboardingDismissed: boolean;
  analyticsConsent: boolean;
  notifications: boolean;
  pilotAnalyticsEnabled: boolean;
  operator: boolean;
  cohort: "pilot" | "internal" | "none";
  hasGroup: boolean;
  hasInvite: boolean;
  hasDraft: boolean;
  closurePending: boolean;
};
export type CareStatus = "received" | "in-review" | "resolved" | "cancelled";
export type CareCase = {
  id: string;
  kind: CareCaseInput["kind"];
  category: CareCaseInput["category"];
  targetType: CareCaseInput["targetType"];
  targetId: string | null;
  groupId: string | null;
  details: string;
  shareWithHost: boolean;
  status: CareStatus;
  version: number;
  createdAt: string;
  updatedAt: string;
  // Reporter identity is only returned to their own account and platform operators.
  ownerId?: string;
  notes: {
    status: CareStatus;
    note: string;
    by: "reporter" | "host" | "operator";
    createdAt: string;
  }[];
};
export type AnalyticsEvent =
  | "group_created"
  | "invite_created"
  | "invite_accepted"
  | "public_group_joined"
  | "draft_created"
  | "draft_contributor_invited"
  | "draft_revised"
  | "native_entry_confirmed"
  | "contest_entry_locked"
  | "parlay_eligible"
  | "intent_approved"
  | "order_filled"
  | "receipt_settled"
  | "next_round_published";
export type AnalyticsSummary = {
  enabled: boolean;
  enrolled: number;
  consented: number;
  counts: {
    event: AnalyticsEvent;
    provenance: "social" | "authoritative";
    mode: "none" | "native" | "individual" | "joint";
    events: number;
    users: number;
  }[];
};
export type GroupModerationRecord = {
  id: string;
  actorId: string;
  targetId: string;
  action: "remove-member" | "change-role" | "revoke-invite";
  reason: string;
  createdAt: string;
};
