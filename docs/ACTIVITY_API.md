# Actionable Activity

Activity combines existing inbox notices, addressed group invites, current Shared Slip actions, confirmed market results, and the Operations payout ledger. The unread badge refreshes in the app. Read state is separate from completion, so marking a request read leaves it under **Needs action** while a response is due.

- A host can invite an existing Sledge account by username and revoke a pending invite. The recipient alone can accept or decline. Invite links still work for friends who have yet to create an account.
- A slip approval follows the current review. Funding starts with the leader. Co-owners see their own funding action after Solana confirms the leader's share. Review and funding links focus the relevant controls.
- Results are read from the latest eligible Solana pools and parlays in the participant's own receipts. The Activity window includes up to 25 of each kind from the last 30 days. Confirmed payout and refund notices link to the settlement transaction. The backend uses the existing Operations ledger for those notices and only reads the viewer's entitlements.
- Account preferences control co-owner, funding, result and payout updates. The global notification switch suppresses unread badges. Addressed group invites remain visible to let a recipient respond.

## API and rollout

Routes under `/api/v1` are authenticated.

| Route | Purpose |
| --- | --- |
| `GET /activity` | Returns the viewer's feed, with `partial: true` if chain updates could not load. |
| `POST /activity/read` | Marks up to 120 keys read for the signed-in account. |
| `GET /groups/:id/activity-invites` | Lists invitations sent for the group. Owner or host. |
| `POST /groups/:id/activity-invites` | Sends an expiring invite by username. Owner or host. |
| `POST /groups/:id/activity-invites/:inviteId/revoke` | Revokes a sent invite. Owner or host. |
| `POST /activity/invites/:id/respond` | Accepts or declines an invite. Recipient only. |

Apply `social_0003_actionable_activity` before deploying the backend. The frontend can read the legacy inbox during rollout. Payout notices require the Operations API release, its `ops_0001_chain_transactions` migration, and the keeper writing the ledger. Confirmed payments that predate the ledger are outside this feed's historical coverage. Matchday and Activity source proofs are validated together during the deferred hosted QA run.

Run `pnpm --filter @vertigo/consumer-api exec vitest run src/activity.test.ts` for local API tests. The frontend has a separate browser test covering invite acceptance, deep links, operation states and mobile layout.
