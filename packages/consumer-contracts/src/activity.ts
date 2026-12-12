export type ActivityKind =
  | "invite"
  | "approval"
  | "funding"
  | "result"
  | "payout"
  | "reminder"
  | "update";
export type ActivityTarget =
  | { kind: "group"; groupId: string }
  | { kind: "matchday"; groupId: string; roomId: string }
  | { kind: "slip"; groupId: string; draftId: string }
  | { kind: "pool" | "parlay"; address: string }
  | { kind: "receipt"; signature: string; network: "devnet" | "localnet" }
  | { kind: "market"; address: string; network: "devnet" | "localnet" }
  | { kind: "predictions" }
  | { kind: "invite"; inviteId: string };
export type ActivityItem = {
  id: string;
  kind: ActivityKind;
  title: string;
  detail: string | null;
  occurredAt: string;
  readAt: string | null;
  needsAction: boolean;
  target: ActivityTarget | null;
};
export type ActivityFeed = { items: ActivityItem[]; partial: boolean };
export type SentActivityInvite = {
  id: string;
  username: string;
  expiresAt: string;
  status: "pending" | "accepted" | "declined" | "expired" | "revoked";
};
