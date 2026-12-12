import { sharedParlayMigration } from "./db/shared-parlay-migrations";
import { accountReady } from "./account";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  ConsumerError,
  type Group,
  type GroupDetail,
  type Member,
  type Team,
  type Role,
  type Draft,
  type DraftPick,
  type Principal,
  type Profile,
  type WalletLink,
} from "@vertigo/consumer-contracts";
import type { Database, Tx } from "./db";
import { baseEoaProof, type WalletProofAdapter } from "./wallet-proof";
import {recordConsumerFact,type AnalyticsOptions} from "./analytics";
import type {AnalyticsEvent} from "@vertigo/consumer-contracts";

const hash = (value: string) =>
  createHash("sha256").update(value).digest("hex");
const first = async <T extends Record<string, unknown>>(
  tx: Tx,
  sql: string,
  params: unknown[] = [],
) => (await tx.query<T>(sql, params)).rows[0];
function fail(
  code: ConstructorParameters<typeof ConsumerError>[0],
  message: string,
): never {
  throw new ConsumerError(code, message);
}
type Actor = Principal;
type GroupRow = Omit<Group, "role"> & { role: Role | null };
export type VerifiedIdentity = { subject: string; sessionId: string };
export async function resolvePrincipal(
  db: Database,
  identity: VerifiedIdentity,
): Promise<Actor> {
  const row =
    (await first<{ id: string; status: string }>(
      db,
      "SELECT id,status FROM consumer.users WHERE auth_subject=$1",
      [identity.subject],
    )) ??
    (await first<{ id: string; status: string }>(
      db,
      `INSERT INTO consumer.users(id,auth_subject,display_name)
    VALUES($1,$2,'New member') ON CONFLICT(auth_subject) DO UPDATE SET auth_subject=EXCLUDED.auth_subject RETURNING id,status`,
      [randomUUID(), identity.subject],
    ));
  if (!row || row.status !== "active")
    fail("FORBIDDEN", "Your account is unavailable.");
  return { userId: row.id, sessionId: identity.sessionId };
}
export async function rate(
  tx: Tx,
  actor: Actor,
  action: string,
  limit: number,
) {
  const r = await first<{ count: number }>(
    tx,
    `INSERT INTO consumer.rate_limits(user_id,action,bucket) VALUES($1,$2,floor(extract(epoch FROM now())/3600)::bigint)
    ON CONFLICT(user_id,action,bucket) DO UPDATE SET count=consumer.rate_limits.count+1 RETURNING count`,
    [actor.userId, action],
  );
  if (!r || r.count > limit)
    fail("RATE_LIMIT", "Too many requests. Try again later.");
}
async function memberGroup(
  tx: Tx,
  groupId: string,
  actor: Actor | null,
  lock = false,
  activeOnly = false,
): Promise<GroupRow> {
  if (lock) {
    // All social mutations share this parent lock. A must use this same Tx.
    await tx.query("SELECT id FROM consumer.groups WHERE id=$1 FOR UPDATE", [
      groupId,
    ]);
  }
  const group = await first<GroupRow>(
    tx,
    `SELECT g.id,g.name,g.description,g.visibility,g.version,m.role FROM consumer.groups g
    LEFT JOIN consumer.memberships m ON m.group_id=g.id AND m.user_id=$2 AND m.active WHERE g.id=$1`,
    [groupId, actor?.userId ?? null],
  );
  if (!group || (!group.role && group.visibility === "private"))
    fail("NOT_FOUND", "Group not found.");
  if (activeOnly && !group.role) fail("FORBIDDEN", "Join this group first.");
  return group;
}
function host(group: GroupRow) {
  if (group.role !== "owner" && group.role !== "host")
    fail("FORBIDDEN", "Host access is required.");
}
function owner(group: GroupRow) {
  if (group.role !== "owner") fail("FORBIDDEN", "Owner access is required.");
}
async function activeMember(tx: Tx, groupId: string, userId: string) {
  const row = await first<{ role: Role }>(
    tx,
    "SELECT role FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND active",
    [groupId, userId],
  );
  if (!row) fail("NOT_FOUND", "Member not found.");
  return row.role;
}
export async function join(tx: Tx, groupId: string, userId: string) {
  await tx.query(
    `INSERT INTO consumer.memberships(group_id,user_id,role) VALUES($1,$2,'member')
    ON CONFLICT(group_id,user_id) DO UPDATE SET active=true,role='member' WHERE NOT consumer.memberships.active`,
    [groupId, userId],
  );
}
// A's future domain outbox may call this inside its own transaction with a stable fact ID.
// Read-time membership filtering also prevents removed members seeing later private notices.
export async function notifyMember(
  tx: Tx,
  input: {
    userId: string;
    groupId: string | null;
    factId: string;
    message: string;
  },
) {
  await tx.query(
    `INSERT INTO consumer.inbox(id,user_id,group_id,fact_id,message)
    SELECT $1,$2,$3,$4,$5 WHERE ($3::uuid IS NULL OR EXISTS(SELECT 1 FROM consumer.memberships WHERE group_id=$3 AND user_id=$2 AND active))
    AND NOT EXISTS(SELECT 1 FROM consumer.account_preferences WHERE user_id=$2 AND NOT notifications)
    ON CONFLICT(user_id,fact_id) DO NOTHING`,
    [randomUUID(), input.userId, input.groupId, input.factId, input.message],
  );
}
export function social(
  db: Database,
  origin: string,
  walletProof: WalletProofAdapter = baseEoaProof,
  analytics?:AnalyticsOptions,
) {
  const fact=(tx:Tx,a:Actor,event:AnalyticsEvent,groupId:string,key:string)=>recordConsumerFact(tx,analytics,{userId:a.userId,groupId,event,factKey:event+":"+key,provenance:"social",mode:"none"});
  const audit=(tx:Tx,a:Actor,groupId:string,targetId:string,action:string,reason:string)=>tx.query("INSERT INTO consumer.group_moderation_audit(id,group_id,actor_id,target_id,action,reason) VALUES($1,$2,$3,$4,$5,$6)",[randomUUID(),groupId,a.userId,targetId,action,reason]);
  return {
    async profile(actor: Actor): Promise<Profile> {
      const row = await first<Profile>(
        db,
        'SELECT id,display_name AS "displayName" FROM consumer.users WHERE id=$1',
        [actor.userId],
      );
      if (!row) fail("AUTH_REQUIRED", "Sign in again.");
      return row;
    },
    async updateProfile(actor: Actor, displayName: string) {
      await db.query("UPDATE consumer.users SET display_name=$1 WHERE id=$2", [
        displayName,
        actor.userId,
      ]);
      return this.profile(actor);
    },
    async groups(actor: Actor | null): Promise<Group[]> {
      return (
        await db.query<GroupRow>(
          `SELECT g.id,g.name,g.description,g.visibility,g.version,m.role FROM consumer.groups g LEFT JOIN consumer.memberships m
        ON m.group_id=g.id AND m.user_id=$1 AND m.active WHERE g.visibility='public' OR m.role IS NOT NULL ORDER BY g.created_at DESC LIMIT 100`,
          [actor?.userId ?? null],
        )
      ).rows;
    },
    async group(groupId: string, actor: Actor | null): Promise<GroupDetail> {
      return db.transaction(async (tx) => {
        const g = await memberGroup(tx, groupId, actor, true);
        if (!g.role) return { ...g, members: [], rooms: [], teams: [] };
        const expanded=await accountReady(tx);
        const members = (
          await tx.query<Member>(
            `SELECT u.id AS "userId",u.display_name AS "displayName",m.role ${expanded?", a.username,a.avatar":""} FROM consumer.memberships m
          JOIN consumer.users u ON u.id=m.user_id ${expanded?"LEFT JOIN consumer.account_settings a ON a.user_id=u.id":""} WHERE m.group_id=$1 AND m.active ORDER BY u.display_name,u.id`,
            [groupId],
          )
        ).rows;
        const rooms = (
          await tx.query<{
            id: string;
            name: string;
            description: string;
            version: number;
          }>(
            "SELECT id,name,description,version FROM consumer.rooms WHERE group_id=$1 ORDER BY name,id",
            [groupId],
          )
        ).rows;
        const teams = (
          await tx.query<Team>(
            `SELECT t.id,t.name,t.version,COALESCE((SELECT jsonb_agg(tm.user_id ORDER BY tm.user_id) FROM consumer.team_members tm WHERE tm.team_id=t.id),'[]'::jsonb) AS "userIds"
          FROM consumer.teams t WHERE t.group_id=$1 ORDER BY t.name,t.id`,
            [groupId],
          )
        ).rows;
        return { ...g, members, rooms, teams };
      });
    },
    async createGroup(
      actor: Actor,
      input: { name: string; description: string; visibility: string },
    ) {
      return db.transaction(async (tx) => {
        await rate(tx, actor, "create-group", 10);
        const id = randomUUID();
        await tx.query(
          "INSERT INTO consumer.groups(id,name,description,visibility) VALUES($1,$2,$3,$4)",
          [id, input.name, input.description, input.visibility],
        );
        await tx.query(
          "INSERT INTO consumer.memberships(group_id,user_id,role) VALUES($1,$2,'owner')",
          [id, actor.userId],
        );
        await fact(tx,actor,"group_created",id,id);
        return { id };
      });
    },
    async editGroup(
      actor: Actor,
      id: string,
      input: {
        name: string;
        description: string;
        visibility: string;
        version: number;
      },
    ) {
      return db.transaction(async (tx) => {
        const g = await memberGroup(tx, id, actor, true, true);
        host(g);
        if (g.version !== input.version)
          fail("CONFLICT", "Group changed. Refresh and try again.");
        if (g.visibility !== input.visibility) owner(g);
        await tx.query(
          "UPDATE consumer.groups SET name=$1,description=$2,visibility=$3,version=version+1 WHERE id=$4",
          [input.name, input.description, input.visibility, id],
        );
        return { id };
      });
    },
    async joinPublic(actor: Actor, id: string) {
      return db.transaction(async (tx) => {
        await rate(tx, actor, "join-group", 30);
        const g = await memberGroup(tx, id, actor, true);
        if (g.role) return { id };
        if (g.visibility !== "public") fail("NOT_FOUND", "Group not found.");
        if (
          await first(
            tx,
            "SELECT 1 FROM consumer.memberships WHERE group_id=$1 AND user_id=$2 AND NOT active",
            [id, actor.userId],
          )
        )
          fail("FORBIDDEN", "A host must invite you back.");
        await join(tx, id, actor.userId);
        await fact(tx,actor,"public_group_joined",id,id);
        return { id };
      });
    },
    async changeRole(
      actor: Actor,
      id: string,
      userId: string,
      role: "host" | "member",
      reason="Role updated by group owner",
    ) {
      return db.transaction(async (tx) => {
        owner(await memberGroup(tx, id, actor, true, true));
        if ((await activeMember(tx, id, userId)) === "owner")
          fail("FORBIDDEN", "The owner cannot be changed here.");
        await tx.query(
          "UPDATE consumer.memberships SET role=$1 WHERE group_id=$2 AND user_id=$3",
          [role, id, userId],
        );
        await audit(tx,actor,id,userId,"change-role",reason);
        return { id };
      });
    },
    async removeMember(actor: Actor, id: string, userId: string,reason="Membership removed by host") {
      return db.transaction(async (tx) => {
        const g = await memberGroup(tx, id, actor, true, true);
        host(g);
        const target = await activeMember(tx, id, userId);
        if (target === "owner" || (target === "host" && g.role !== "owner"))
          fail("FORBIDDEN", "This member cannot be removed.");
        await tx.query(
          "UPDATE consumer.memberships SET active=false WHERE group_id=$1 AND user_id=$2",
          [id, userId],
        );
        await tx.query(
          "UPDATE consumer.teams SET version=version+1 WHERE group_id=$1 AND id IN (SELECT team_id FROM consumer.team_members WHERE user_id=$2)",
          [id, userId],
        );
        await tx.query(
          "DELETE FROM consumer.team_members WHERE user_id=$2 AND team_id IN (SELECT id FROM consumer.teams WHERE group_id=$1)",
          [id, userId],
        );
        await tx.query(
          `UPDATE consumer.parlay_reviews r SET version=version+1,state=jsonb_set(state,'{status}','"cancelled"')
            WHERE state->>'status'='collecting' AND draft_id IN
            (SELECT d.id FROM consumer.drafts d LEFT JOIN consumer.draft_collaborators dc ON dc.draft_id=d.id WHERE d.group_id=$1 AND (d.created_by=$2 OR dc.user_id=$2))`,
          [id, userId],
        );
        if (await sharedParlayReady(tx)) {
          await tx.query(
            `UPDATE consumer.shared_parlay_workspaces SET review=NULL,approvals='{}'::jsonb,review_number=review_number+1
             WHERE review IS NOT NULL AND entry_address IS NULL AND draft_id IN (
               SELECT d.id FROM consumer.drafts d LEFT JOIN consumer.draft_collaborators dc ON dc.draft_id=d.id
               WHERE d.group_id=$1 AND (d.created_by=$2 OR dc.user_id=$2)
             )`,
            [id,userId],
          );
        }
        await tx.query(
          "DELETE FROM consumer.draft_collaborators WHERE user_id=$2 AND draft_id IN (SELECT id FROM consumer.drafts WHERE group_id=$1)",
          [id, userId],
        );
        await audit(tx,actor,id,userId,"remove-member",reason);
        return { id };
      });
    },
    async createInvite(
      actor: Actor,
      id: string,
      input: { hours: number; maxUses: number },
    ) {
      return db.transaction(async (tx) => {
        host(await memberGroup(tx, id, actor, true, true));
        await rate(tx, actor, "invite", 30);
        const inviteId = randomUUID(),
          token = randomBytes(32).toString("base64url");
        const row = await first<{ expiresAt: Date }>(
          tx,
          `INSERT INTO consumer.invites(id,group_id,token_hash,created_by,expires_at,max_uses)
          VALUES($1,$2,$3,$4,now()+($5::integer*interval '1 hour'),$6) RETURNING expires_at AS "expiresAt"`,
          [inviteId, id, hash(token), actor.userId, input.hours, input.maxUses],
        );
        await fact(tx,actor,"invite_created",id,inviteId);
        return {
          id: inviteId,
          token,
          expiresAt: row!.expiresAt,
          maxUses: input.maxUses,
        };
      });
    },
    async invites(actor: Actor, id: string) {
      return db.transaction(async (tx) => {
        host(await memberGroup(tx, id, actor, true, true));
        return (
          await tx.query(
            `SELECT id,expires_at AS "expiresAt",max_uses AS "maxUses",uses,revoked FROM consumer.invites WHERE group_id=$1 ORDER BY expires_at DESC LIMIT 100`,
            [id],
          )
        ).rows;
      });
    },
    async revokeInvite(actor: Actor, inviteId: string,reason="Invite revoked by host") {
      return db.transaction(async (tx) => {
        const r = await first<{ group_id: string }>(
          tx,
          "SELECT group_id FROM consumer.invites WHERE id=$1",
          [inviteId],
        );
        if (!r) fail("NOT_FOUND", "Invite not found.");
        host(await memberGroup(tx, r.group_id, actor, true, true));
        const update=await tx.query("UPDATE consumer.invites SET revoked=true WHERE id=$1 AND NOT revoked RETURNING id", [
          inviteId,
        ]);
        if(update.rows.length)await audit(tx,actor,r.group_id,inviteId,"revoke-invite",reason);
        return { id: inviteId };
      });
    },
    async previewInvite(token: string) {
      const r = await first<{ name: string }>(
        db,
        `SELECT g.name FROM consumer.invites i JOIN consumer.groups g ON g.id=i.group_id
        WHERE i.token_hash=$1 AND NOT i.revoked AND i.expires_at>now() AND i.uses<i.max_uses`,
        [hash(token)],
      );
      if (!r) fail("EXPIRED", "This invite is expired, used or revoked.");
      return r;
    },
    async acceptInvite(actor: Actor, token: string) {
      return db.transaction(async (tx) => {
        await rate(tx, actor, "accept-invite", 30);
        const ref = await first<{ group_id: string }>(
          tx,
          "SELECT group_id FROM consumer.invites WHERE token_hash=$1",
          [hash(token)],
        );
        if (!ref) fail("EXPIRED", "This invite is unavailable.");
        await tx.query(
          "SELECT id FROM consumer.groups WHERE id=$1 FOR UPDATE",
          [ref.group_id],
        );
        const i = await first<{ id: string; valid: boolean }>(
          tx,
          `SELECT id,(NOT revoked AND expires_at>now() AND uses<max_uses) AS valid FROM consumer.invites WHERE token_hash=$1 FOR UPDATE`,
          [hash(token)],
        );
        if (!i) fail("EXPIRED", "This invite is unavailable.");
        const membership = await first<{ active: boolean }>(
          tx,
          "SELECT active FROM consumer.memberships WHERE group_id=$1 AND user_id=$2",
          [ref.group_id, actor.userId],
        );
        if (membership?.active) return { id: ref.group_id };
        const used = await first(
          tx,
          "SELECT 1 FROM consumer.invite_acceptances WHERE invite_id=$1 AND user_id=$2",
          [i.id, actor.userId],
        );
        if (!i.valid || used)
          fail("EXPIRED", "This invite is expired, used or revoked.");
        await join(tx, ref.group_id, actor.userId);
        await tx.query(
          "INSERT INTO consumer.invite_acceptances(invite_id,user_id) VALUES($1,$2)",
          [i.id, actor.userId],
        );
        await tx.query("UPDATE consumer.invites SET uses=uses+1 WHERE id=$1", [
          i.id,
        ]);
        await notifyMember(tx, {
          userId: actor.userId,
          groupId: ref.group_id,
          factId: "invite:" + i.id,
          message: "You joined a new group.",
        });
        await fact(tx,actor,"invite_accepted",ref.group_id,i.id);
        return { id: ref.group_id };
      });
    },
    async createRoom(
      actor: Actor,
      id: string,
      input: { name: string; description: string },
    ) {
      return db.transaction(async (tx) => {
        host(await memberGroup(tx, id, actor, true, true));
        await rate(tx, actor, "room", 30);
        const roomId = randomUUID();
        await tx.query(
          "INSERT INTO consumer.rooms(id,group_id,name,description) VALUES($1,$2,$3,$4)",
          [roomId, id, input.name, input.description],
        );
        return { id: roomId };
      });
    },
    async editRoom(
      actor: Actor,
      id: string,
      input: { name: string; description: string; version: number },
    ) {
      return db.transaction(async (tx) => {
        const ref = await first<{ group_id: string }>(
          tx,
          "SELECT group_id FROM consumer.rooms WHERE id=$1",
          [id],
        );
        if (!ref) fail("NOT_FOUND", "Room not found.");
        host(await memberGroup(tx, ref.group_id, actor, true, true));
        const r = await tx.query(
          "UPDATE consumer.rooms SET name=$1,description=$2,version=version+1 WHERE id=$3 AND version=$4 RETURNING id",
          [input.name, input.description, id, input.version],
        );
        if (!r.rows.length)
          fail("CONFLICT", "Room changed. Refresh and try again.");
        return { id };
      });
    },
    async createTeam(actor: Actor, id: string, name: string) {
      return db.transaction(async (tx) => {
        await memberGroup(tx, id, actor, true, true);
        await rate(tx, actor, "team", 30);
        const teamId = randomUUID();
        await tx.query(
          "INSERT INTO consumer.teams(id,group_id,name,created_by) VALUES($1,$2,$3,$4)",
          [teamId, id, name, actor.userId],
        );
        await tx.query(
          "INSERT INTO consumer.team_members(team_id,user_id) VALUES($1,$2)",
          [teamId, actor.userId],
        );
        return { id: teamId };
      });
    },
    async changeTeam(
      actor: Actor,
      teamId: string,
      userId: string,
      version: number,
      add: boolean,
    ) {
      return db.transaction(async (tx) => {
        const ref = await first<{ group_id: string }>(
          tx,
          "SELECT group_id FROM consumer.teams WHERE id=$1",
          [teamId],
        );
        if (!ref) fail("NOT_FOUND", "Team not found.");
        const g = await memberGroup(tx, ref.group_id, actor, true, true);
        const t = await first<{ version: number; created_by: string }>(
          tx,
          "SELECT version,created_by FROM consumer.teams WHERE id=$1 FOR UPDATE",
          [teamId],
        );
        if (!t || t.version !== version)
          fail("CONFLICT", "Roster changed. Refresh first.");
        // A member controls their own membership; a host or team creator may remove, never enroll another user without consent.
        if (add && userId !== actor.userId)
          fail("FORBIDDEN", "Members must join teams themselves.");
        if (
          !add &&
          userId !== actor.userId &&
          actor.userId !== t.created_by &&
          g.role === "member"
        )
          fail("FORBIDDEN", "You cannot edit this roster.");
        await activeMember(tx, ref.group_id, userId);
        const result = add
          ? await tx.query(
              "INSERT INTO consumer.team_members(team_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING user_id",
              [teamId, userId],
            )
          : await tx.query(
              "DELETE FROM consumer.team_members WHERE team_id=$1 AND user_id=$2 RETURNING user_id",
              [teamId, userId],
            );
        if (result.rows.length)
          await tx.query(
            "UPDATE consumer.teams SET version=version+1 WHERE id=$1",
            [teamId],
          );
        return { id: teamId };
      });
    },
    async wallets(actor: Actor): Promise<WalletLink[]> {
      return (
        await db.query<WalletLink>(
          "SELECT id,namespace,network,address FROM consumer.wallet_links WHERE user_id=$1 AND NOT revoked ORDER BY verified_at",
          [actor.userId],
        )
      ).rows;
    },
    async challenge(
      actor: Actor,
      account: { namespace: string; network: string; address: string },
    ) {
      return db.transaction(async (tx) => {
        await rate(tx, actor, "wallet-challenge", 20);
        const normalized = walletProof.normalize(account);
        const id = randomUUID(),
          address = normalized.address,
          nonce = randomBytes(24).toString("hex");
        const message = [
          "Sledge: prove ownership of a funding wallet.",
          "This signature does not authorize spending or sign-in.",
          origin,
          "Account: " + address,
          "Network: " + normalized.namespace + ":" + normalized.network,
          "Challenge: " + id,
          "Nonce: " + nonce,
        ].join("\n");
        await tx.query(
          `INSERT INTO consumer.wallet_challenges(id,user_id,session_id,namespace,network,address,message,expires_at)
          VALUES($1,$2,$3,$4,$5,$6,$7,now()+interval '5 minutes')`,
          [
            id,
            actor.userId,
            actor.sessionId,
            normalized.namespace,
            normalized.network,
            address,
            message,
          ],
        );
        return { id, message };
      });
    },
    async linkWallet(actor: Actor, id: string, signature: string) {
      // This adapter proves EOA ownership only. Smart wallet support requires A's chain verifier.
      const proof = await first<{
        namespace: string;
        network: string;
        address: string;
        message: string;
      }>(
        db,
        `SELECT namespace,network,address,message FROM consumer.wallet_challenges WHERE id=$1 AND user_id=$2 AND session_id=$3 AND NOT consumed AND expires_at>now()`,
        [id, actor.userId, actor.sessionId],
      );
      if (
        !proof ||
        !(await walletProof.verify({ ...proof, signature }).catch(() => false))
      )
        fail("INVALID_INPUT", "Wallet proof is invalid or expired.");
      return db.transaction(async (tx) => {
        const r = await first<{
          namespace: string;
          network: string;
          address: string;
        }>(
          tx,
          `UPDATE consumer.wallet_challenges SET consumed=true WHERE id=$1 AND user_id=$2 AND session_id=$3 AND NOT consumed AND expires_at>now() RETURNING namespace,network,address`,
          [id, actor.userId, actor.sessionId],
        );
        if (!r)
          fail("CONFLICT", "Wallet challenge was already used or expired.");
        const linked = await first<{ id: string }>(
          tx,
          `INSERT INTO consumer.wallet_links(id,user_id,namespace,network,address) VALUES($1,$2,$3,$4,$5)
          ON CONFLICT(namespace,network,address) DO UPDATE SET revoked=false,verified_at=now() WHERE consumer.wallet_links.user_id=EXCLUDED.user_id RETURNING id`,
          [randomUUID(), actor.userId, r.namespace, r.network, r.address],
        );
        if (!linked)
          fail("CONFLICT", "This wallet is linked to another account.");
        return { ...r, id: linked.id };
      });
    },
    async revokeWallet(actor: Actor, id: string) {
      const r = await db.query(
        "UPDATE consumer.wallet_links SET revoked=true WHERE id=$1 AND user_id=$2 RETURNING id",
        [id, actor.userId],
      );
      if (!r.rows.length) fail("NOT_FOUND", "Wallet not found.");
      return { id };
    },
    async createDraft(actor: Actor, groupId: string, name: string) {
      return db.transaction(async (tx) => {
        await memberGroup(tx, groupId, actor, true, true);
        await rate(tx, actor, "draft", 30);
        const id = randomUUID(),
          digest = draftDigest([]);
        await tx.query(
          "INSERT INTO consumer.drafts(id,group_id,name,created_by) VALUES($1,$2,$3,$4)",
          [id, groupId, name, actor.userId],
        );
        await tx.query(
          "INSERT INTO consumer.draft_revisions(draft_id,revision,digest,picks) VALUES($1,1,$2,'[]'::jsonb)",
          [id, digest],
        );
        await fact(tx,actor,"draft_created",groupId,id);
        return { id };
      });
    },
    async drafts(actor: Actor, groupId: string) {
      return db.transaction(async (tx) => {
        await memberGroup(tx, groupId, actor, true, true);
        return (
          await tx.query<{ id: string; name: string; revision: number }>(
            `SELECT d.id,d.name,d.revision FROM consumer.drafts d WHERE d.group_id=$1 AND (d.created_by=$2 OR EXISTS(SELECT 1 FROM consumer.draft_collaborators dc WHERE dc.draft_id=d.id AND dc.user_id=$2)) ORDER BY d.name,d.id`,
            [groupId, actor.userId],
          )
        ).rows;
      });
    },
    async draft(actor: Actor, id: string) {
      return db.transaction(async (tx) => readDraft(tx, actor, id));
    },
    async addCollaborator(actor: Actor, id: string, userId: string) {
      return db.transaction(async (tx) => {
        const d = await draftContext(tx, actor, id);
        if (d.created_by !== actor.userId)
          fail("FORBIDDEN", "Only the draft creator can add collaborators.");
        await assertDraftEditable(tx, id);
        await activeMember(tx, d.group_id, userId);
        if (userId === actor.userId)
          fail("INVALID_INPUT", "You already own this draft.");
        const r = await tx.query(
          "INSERT INTO consumer.draft_collaborators(draft_id,user_id) VALUES($1,$2) ON CONFLICT DO NOTHING RETURNING user_id",
          [id, userId],
        );
        if (r.rows.length) {
          await invalidateParlayReview(tx, id);
          await invalidateSharedReview(tx,id);
          await notifyMember(tx, {
            userId,
            groupId: d.group_id,
            factId: "draft:" + id,
            message: "You were invited to a shared draft.",
          });
          await fact(tx,actor,"draft_contributor_invited",d.group_id,id+":"+userId);
        }
        return { id };
      });
    },
    async removeCollaborator(actor: Actor, id: string, userId: string) {
      return db.transaction(async (tx) => {
        const d = await draftContext(tx, actor, id);
        if (d.created_by !== actor.userId)
          fail("FORBIDDEN", "Only the draft creator can remove collaborators.");
        await assertDraftEditable(tx, id);
        const removed = await tx.query(
          "DELETE FROM consumer.draft_collaborators WHERE draft_id=$1 AND user_id=$2 RETURNING user_id",
          [id, userId],
        );
        if (removed.rows.length) {
          await invalidateParlayReview(tx, id);
          await invalidateSharedReview(tx,id);
        }
        return { id };
      });
    },
    async reviseDraft(
      actor: Actor,
      id: string,
      revision: number,
      input: Omit<DraftPick, "contributorId">[],
    ) {
      return db.transaction(async (tx) => {
        return reviseDraft(tx, actor, id, revision, input, (groupId, key) => fact(tx, actor, "draft_revised", groupId, key));
      });
    },
    async inbox(actor: Actor) {
      return (
        await db.query(
          `SELECT i.id,i.message,i.created_at AS "createdAt",i.read_at AS "readAt" FROM consumer.inbox i WHERE i.user_id=$1 AND (i.group_id IS NULL OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=i.group_id AND m.user_id=$1 AND m.active)) ORDER BY i.created_at DESC LIMIT 100`,
          [actor.userId],
        )
      ).rows;
    },
    async readInbox(actor: Actor, id: string) {
      const r = await db.query(
        "UPDATE consumer.inbox i SET read_at=COALESCE(read_at,now()) WHERE id=$1 AND user_id=$2 AND (group_id IS NULL OR EXISTS(SELECT 1 FROM consumer.memberships m WHERE m.group_id=i.group_id AND m.user_id=$2 AND m.active)) RETURNING id",
        [id, actor.userId],
      );
      if (!r.rows.length) fail("NOT_FOUND", "Notification not found.");
      return { id };
    },
  };
}
function draftDigest(picks: DraftPick[]) {
  return hash(
    JSON.stringify([
      "b1-social-0.1",
      picks.map((p) => [
        p.sourceId,
        p.marketId,
        p.criteriaVersion,
        p.outcomeId,
        p.contributorId,
      ]),
    ]),
  );
}
async function reviseDraft(
  tx: Tx, actor: Actor, id: string, revision: number,
  input: Omit<DraftPick, "contributorId">[],
  recordRevision?: (groupId: string, key: string) => Promise<unknown>,
) {
    const d = await readDraft(tx, actor, id);
    await assertDraftEditable(tx, id);
    if (d.revision !== revision)
      fail("CONFLICT", "This draft changed. Reload before editing.");
    // Retain authorship for unchanged picks. Users may edit/remove only their own picks.
    const key = (p: { sourceId: string; marketId: string }) =>
      JSON.stringify([p.sourceId, p.marketId]);
    const canRemove = (p: DraftPick) =>
      p.contributorId === actor.userId ||
      (actor.userId === d.ownerId &&
        !d.collaboratorIds.includes(p.contributorId));
    const next: DraftPick[] = input.map((p) => {
      const old = d.picks.find((q) => key(q) === key(p));
      if (
        old &&
        old.contributorId !== actor.userId &&
        (old.outcomeId !== p.outcomeId ||
          old.criteriaVersion !== p.criteriaVersion)
      )
        fail("FORBIDDEN", "You cannot change another contributor's pick.");
      return { ...p, contributorId: old?.contributorId ?? actor.userId };
    });
    if (
      d.picks.some(
        (p) => !canRemove(p) && !next.some((q) => key(q) === key(p)),
      )
    )
      fail(
        "FORBIDDEN",
        "You cannot remove another active contributor's pick.",
      );
    const digest = draftDigest(next),
      v = revision + 1;
    await tx.query(
      "INSERT INTO consumer.draft_revisions(draft_id,revision,digest,picks) VALUES($1,$2,$3,$4::jsonb)",
      [id, v, digest, JSON.stringify(next)],
    );
    await tx.query("UPDATE consumer.drafts SET revision=$2 WHERE id=$1", [
      id,
      v,
    ]);
    if(digest!==d.digest&&next.length&&!next.some(p=>p.sourceId==="vertigo-fixture"||p.sourceId==="vertigo-native-practice"))
      await recordRevision?.(d.groupId,id+":"+v);
    return { ...d, revision: v, digest, picks: next };
}
export async function sharedParlayReady(tx: Tx) {
  return !!(await first(tx, "SELECT id FROM consumer.migrations WHERE id=$1", [sharedParlayMigration.id]));
}
async function invalidateSharedReview(tx: Tx, id: string) {
  if (await sharedParlayReady(tx))
    await tx.query(
      "UPDATE consumer.shared_parlay_workspaces SET review=NULL,approvals='{}'::jsonb,review_number=review_number+1 WHERE draft_id=$1 AND review IS NOT NULL AND entry_address IS NULL",
      [id],
    );
}
async function assertDraftEditable(tx: Tx, id: string) {
  if (await sharedParlayReady(tx) && await first(tx, "SELECT 1 FROM consumer.shared_parlay_workspaces WHERE draft_id=$1 AND entry_address IS NOT NULL", [id]))
    fail("CONFLICT", "Funding has started. This shared slip is locked.");
  if (
    await first(
      tx,
      "SELECT 1 FROM consumer.parlay_reviews WHERE draft_id=$1 AND state->>'status'='locked'",
      [id],
    )
  )
    fail(
      "CONFLICT",
      "This practice slip is locked. Create a new draft for different selections.",
    );
}
async function invalidateParlayReview(tx: Tx, id: string) {
  await tx.query(
    "UPDATE consumer.parlay_reviews SET version=version+1,state=jsonb_set(state,'{status}','\"cancelled\"') WHERE draft_id=$1 AND state->>'status'='collecting'",
    [id],
  );
}
async function draftContext(tx: Tx, actor: Actor, id: string) {
  const ref = await first<{ group_id: string }>(
    tx,
    "SELECT group_id FROM consumer.drafts WHERE id=$1",
    [id],
  );
  if (!ref) fail("NOT_FOUND", "Draft not found.");
  await memberGroup(tx, ref.group_id, actor, true, true);
  const d = await first<{
    id: string;
    group_id: string;
    name: string;
    revision: number;
    created_by: string;
  }>(
    tx,
    `SELECT d.* FROM consumer.drafts d
    WHERE d.id=$1 AND (d.created_by=$2 OR EXISTS(SELECT 1 FROM consumer.draft_collaborators dc WHERE dc.draft_id=d.id AND dc.user_id=$2)) FOR UPDATE`,
    [id, actor.userId],
  );
  if (!d) fail("NOT_FOUND", "Draft not found.");
  return d;
}
async function readDraft(tx: Tx, actor: Actor, id: string): Promise<Draft> {
  const d = await draftContext(tx, actor, id);
  const r = await first<{ digest: string; picks: DraftPick[] }>(
    tx,
    "SELECT digest,picks FROM consumer.draft_revisions WHERE draft_id=$1 AND revision=$2",
    [id, d.revision],
  );
  if (!r) fail("INTERNAL", "Draft unavailable.");
  const collaboratorIds = (
    await tx.query<{ user_id: string }>(
      "SELECT user_id FROM consumer.draft_collaborators WHERE draft_id=$1 ORDER BY user_id",
      [id],
    )
  ).rows.map((row) => row.user_id);
  return {
    id,
    groupId: d.group_id,
    name: d.name,
    revision: d.revision,
    digest: r.digest,
    picks: r.picks,
    ownerId: d.created_by,
    collaboratorIds,
  };
}
// Transaction-bound integration candidate for A. Caller supplies the existing economic Tx.
export const socialAccess = {
  async authorize(
    tx: Tx,
    actor: Actor,
    capability: "group.read" | "market.publish" | "market.commit",
    groupId: string,
  ) {
    const g = await memberGroup(
      tx,
      groupId,
      actor,
      true,
      capability !== "group.read",
    );
    if (capability === "market.publish") host(g);
  },
  async lockRoster(
    tx: Tx,
    actor: Actor,
    teamId: string,
    expectedVersion: number,
  ) {
    const ref = await first<{ group_id: string }>(
      tx,
      "SELECT group_id FROM consumer.teams WHERE id=$1",
      [teamId],
    );
    if (!ref) fail("NOT_FOUND", "Team not found.");
    await memberGroup(tx, ref.group_id, actor, true, true);
    const t = await first<{ version: number }>(
      tx,
      "SELECT version FROM consumer.teams WHERE id=$1 FOR UPDATE",
      [teamId],
    );
    if (t?.version !== expectedVersion) fail("CONFLICT", "Roster changed.");
    const userIds = (
      await tx.query<{ user_id: string }>(
        `SELECT tm.user_id FROM consumer.team_members tm JOIN consumer.memberships m ON m.user_id=tm.user_id AND m.group_id=$2 AND m.active WHERE tm.team_id=$1 ORDER BY tm.user_id`,
        [teamId, ref.group_id],
      )
    ).rows.map((r) => r.user_id);
    if (!userIds.includes(actor.userId))
      fail("FORBIDDEN", "You are not on this roster.");
    return { teamId, groupId: ref.group_id, version: t.version, userIds };
  },
  readDraft,
  reviseDraft,
  async lockDraft(
    tx: Tx,
    actor: Actor,
    draftId: string,
    expectedRevision: number,
  ) {
    const d = await readDraft(tx, actor, draftId);
    if (d.revision !== expectedRevision) fail("CONFLICT", "Draft changed.");
    return d;
  },
  async authorizeWallet(
    tx: Tx,
    actor: Actor,
    account: { namespace: string; network: string; address: string },
  ) {
    const r = await first(
      tx,
      "SELECT id FROM consumer.wallet_links WHERE user_id=$1 AND namespace=$2 AND network=$3 AND address=$4 AND NOT revoked FOR UPDATE",
      [
        actor.userId,
        account.namespace,
        account.network,
        // EVM addresses are stored lowercase; Solana base58 addresses are case-sensitive.
        account.namespace === "eip155" ? account.address.toLowerCase() : account.address,
      ],
    );
    if (!r) fail("FORBIDDEN", "Link and verify this wallet first.");
  },
};
