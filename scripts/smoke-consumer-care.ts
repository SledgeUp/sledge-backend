// Explicit sandbox-only runtime-role integration check. Uses labeled synthetic principals in a test process;
// it never changes hosted authentication, operator configuration, financial data or actual user records.
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import {
  createConsumerApi,
  postgres,
} from "../packages/consumer-api/src/index";

if (!process.argv.includes("--sandbox-confirm"))
  throw new Error(
    "Opt in to creating labeled synthetic sandbox records with --sandbox-confirm.",
  );
if (existsSync("packages/server/.env.local"))
  process.loadEnvFile("packages/server/.env.local");
if (
  process.env.CONSUMER_ENVIRONMENT !== "sandbox" ||
  !process.env.CONSUMER_DATABASE_URL
)
  throw new Error(
    "An explicitly configured consumer sandbox runtime DSN is required.",
  );
const db = postgres(process.env.CONSUMER_DATABASE_URL);
const origin = "http://localhost:3200";
const runId = randomUUID();
const subject = (role: string) => "b4-smoke:" + runId + ":" + role;
async function call(
  who: string,
  path: string,
  method = "GET",
  body?: unknown,
  operatorId?: string,
  expected = 200,
) {
  const api = createConsumerApi({
    db,
    origin,
    practiceEnabled: true,
    authenticate: async () => ({
      subject: subject(who),
      sessionId: "synthetic-b4-smoke",
    }),
    care: {
      operatorIds: operatorId ? [operatorId] : [],
      analytics: { enabled: false, environment: "sandbox" },
    },
  });
  const response = await api.request("/api/v1" + path, {
    method,
    headers: { origin, "content-type": "application/json" },
    body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
  });
  assert.equal(response.status, expected, path);
  const r = (await response.json()) as { ok: boolean; data?: any };
  if (expected < 400) assert.equal(r.ok, true, path);
  return r.data;
}
try {
  assert.equal(
    (await db.query<{ role: string }>("SELECT current_user AS role")).rows[0]
      ?.role,
    "consumer_runtime",
  );
  const owner = await call("host", "/me");
  const reporter = await call("reporter", "/me");
  await call("host", "/me", "PATCH", { displayName: "B4 QA synthetic host" });
  await call("reporter", "/me", "PATCH", {
    displayName: "B4 QA synthetic reporter",
  });
  const group = await call(
    "host",
    "/groups",
    "POST",
    { name: "B4 QA synthetic moderation group", visibility: "private" },
    undefined,
    201,
  );
  const i = await call(
    "host",
    "/groups/" + group.id + "/invites",
    "POST",
    { hours: 24, maxUses: 1 },
    undefined,
    201,
  );
  await call("reporter", "/invites/" + i.token + "/accept", "POST");
  const settings = await call("reporter", "/care/settings");
  assert.equal(settings.analyticsConsent, false);
  await call("reporter", "/care/settings", "PATCH", {
    onboardingDismissed: true,
    notifications: false,
  });
  const shared = await call(
    "reporter",
    "/care/cases",
    "POST",
    {
      requestId: randomUUID(),
      kind: "report",
      category: "other",
      targetType: "group",
      targetId: group.id,
      groupId: group.id,
      details: "Synthetic B4 QA concern; no real complaint.",
      shareWithHost: true,
    },
    undefined,
    201,
  );
  const queue = await call("host", "/care/groups/" + group.id);
  assert.equal(queue.cases[0].id, shared.id);
  assert.equal(queue.cases[0].ownerId, undefined);
  await call(
    "reporter",
    "/care/groups/" + group.id,
    "GET",
    undefined,
    undefined,
    403,
  );
  const reviewed = await call(
    "host",
    "/care/group-cases/" + shared.id + "/actions",
    "POST",
    {
      version: 1,
      status: "in-review",
      note: "Synthetic report is being reviewed.",
    },
  );
  await call("host", "/care/group-cases/" + shared.id + "/actions", "POST", {
    version: reviewed.version,
    status: "resolved",
    note: "Synthetic smoke review complete.",
  });
  const closure = await call(
    "reporter",
    "/care/cases",
    "POST",
    {
      requestId: randomUUID(),
      kind: "closure",
      category: "deletion",
      targetType: "account",
      targetId: null,
      groupId: null,
      details: "Synthetic QA deletion request only.",
      shareWithHost: false,
      confirmation: "REQUEST DELETION",
    },
    undefined,
    201,
  );
  await call(
    "host",
    "/care/operator/cases/" + closure.id + "/actions",
    "POST",
    {
      version: 1,
      status: "resolved",
      note: "Must refuse destructive completion.",
    },
    owner.id,
    409,
  );
  await call("reporter", "/care/cases/" + closure.id + "/actions", "POST", {
    version: 1,
    status: "cancelled",
    note: "Synthetic QA closure request withdrawn.",
  });
  await call(
    "host",
    "/groups/" + group.id + "/members/" + reporter.id + "/remove",
    "POST",
    { reason: "Synthetic QA access-revocation check." },
  );
  await call(
    "reporter",
    "/groups/" + group.id,
    "GET",
    undefined,
    undefined,
    404,
  );
  const exported = await call("reporter", "/care/export");
  assert.equal(exported.profile.id, reporter.id);
  assert.equal(exported.cases.length, 2);
  assert.equal(exported.settings.closurePending, false);
  assert.equal(exported.profile.auth_subject, undefined);
  assert.equal(exported.memberships[0].active, false);
  assert.equal(
    (await call("host", "/care/groups/" + group.id)).audit[0].reason,
    "Synthetic QA access-revocation check.",
  );
  assert.equal(
    (await call("host", "/care/operator", "GET", undefined, owner.id)).analytics
      .enabled,
    false,
  );
  console.log(
    "Hosted B4 runtime-role smoke passed: preferences, scoped report, moderation audit, withdrawal, former-member export, operator and analytics gates.",
  );
} finally {
  await db.close();
}
