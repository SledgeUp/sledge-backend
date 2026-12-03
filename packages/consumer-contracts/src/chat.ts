import { z } from "zod";

// Group chat: Discord-style text channels. `#general` is the group-wide channel (roomId null);
// each group room is its own channel. Sledge posts cards (new pools, parlays, go-live, wins)
// into the same feed; live pool numbers are joined on the client from the group's pool list.
export const chatPostInput = z
  .object({
    body: z.string().trim().min(1, "Write a message first.").max(500, "Messages are 500 characters or fewer."),
    roomId: z.string().uuid().nullable().default(null),
  })
  .strict();
export const chatReadQuery = z.object({
  roomId: z.string().uuid().optional(),
  after: z.coerce.number().int().min(0).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});

export type ChatKind = "text" | "pool" | "parlay" | "stream" | "win" | "join" | "system";
export type ChatEmbed =
  | { kind: "pool"; question: string; category: string; closeAt: string; address: string; creatorName: string; poolKind: "standard" | "live" }
  | { kind: "parlay"; title: string; legCount: number; entryFee: string; closeAt: string; address: string; creatorName: string }
  | { kind: "stream"; title: string; hostName: string }
  | { kind: "win"; question: string; outcome: "yes" | "no" | "void"; yesTotal: string; noTotal: string; yesPeople: number; noPeople: number };
export type ChatAuthor = { userId: string; displayName: string; role: "owner" | "host" | "member" | null };
export type ChatMessage = {
  id: string;
  seq: number;
  groupId: string;
  roomId: string | null;
  kind: ChatKind;
  /** null for messages posted by Sledge. */
  author: ChatAuthor | null;
  body: string;
  refId: string | null;
  embed: ChatEmbed | null;
  createdAt: string;
  canDelete: boolean;
};
export type ChatPage = {
  messages: ChatMessage[];
  /** Ids in this channel removed recently, so incremental pollers can drop them. */
  removed: string[];
  /** Highest seq returned so far; pass it back as `after`. */
  cursor: number;
  canPost: boolean;
};
export type ChatHead = { groupId: string; lastSeq: number; live: boolean };
