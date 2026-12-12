# Community discovery, personal statistics and matchday templates

This release adds discovery, share cards, personal prediction statistics and recurring matchday templates. Existing settlement, wallet and keeper APIs are used without changes.

## API

All routes are under `/api/v1`. All responses use the existing envelope.

| Route | Behavior |
| --- | --- |
| GET /community/groups | Guest or member. `scope=public\|mine`, `q`, `category=all\|Football\|Cricket\|Other`, `sort=active\|upcoming\|new` and `offset`. Returns up to 24 groups plus the next offset. Activity is recorded stakes and ticket/share funding receipts over seven days, excluding stream pools. Open counts use confirmed market metadata and close times. |
| GET /community/groups/:id | Public groups or active members of a private group. Returns the group summary, aggregate membership, upcoming matchdays and limited open pool/parlay previews, checked against the configured chain. Member identities, receipts and private chat stay behind membership checks. |
| GET /account/prediction-stats?period=all | Signed-in account only. Periods `30`, `90` and `all`. Uses the latest confirmed stake/funding receipt per pool/ticket for time filtering, while grouping all receipts for that position. Counts final one-sided Yes/No calls once per pool, excludes void and two-sided pools, and scores non-void legs of fully funded, scored tickets using the existing Solana adapter. Pending, incomplete and unavailable entries remain visible as separate counts. |
| GET /groups/:groupId/matchday-templates | Group owner or host. List saved templates. |
| POST /groups/:groupId/matchday-templates | Owner or host; save `{name,description,sport}`. |
| POST /groups/:groupId/matchday-templates/:id/schedule | Owner or host; `{startsAt: ISO[]}` with 1–8 distinct future dates within a year. Creates each room and matchday atomically. A repeat of the same name and start time reuses the existing occurrence. |
| POST /groups/:groupId/matchday-templates/:id/delete | Owner or host. Delete a saved template while retaining scheduled matchdays. |

The template stores title, description and sport. Every occurrence starts with its own room, date and no attached fixture, pool or parlay. Hosts can edit the occurrence and use the existing pool and parlay creation workflows. Scheduling runs once per explicit user action, with no repeating background job.

Share cards are generated in the browser as PNG files, with an explicit option to include the user's pick and a separate copyable link/text. They use existing access-controlled pool and parlay links, and omit stakes and wallet addresses.

## Rollout

Apply additive migration `social_0005_matchday_templates` using the migration owner before releasing both branches. It registers the template table and grants the runtime role access. The other three capabilities use existing migrations. Deploy backend first and frontend second. Operations PR #10 is independent; retain both migration entries, contract exports and the app/server route wiring when reconciling branches.

## Deferred hosted QA

- [ ] As a guest, search public groups, filter by category, switch sort order and open a group preview. Copy its URL, sign in, join and reach Matchdays. Confirm private groups appear only for members.
- [ ] Share a confirmed pick and a finalized result; check the PNG and copied link, optional pick visibility and access with a second account.
- [ ] Check personal stats against confirmed pool and co-owned ticket receipts. Verify the period filter, duplicate stakes, two-sided and void cases, and account switching.
- [ ] Save a template from a matchday, schedule two weekly occurrences and reload. Verify each new room is independent, and delete the template without deleting the scheduled rooms. Confirm members without host permissions cannot write templates.

Use local tests before release. Keep the signed-in hosted checks for the combined two-wallet QA run.
