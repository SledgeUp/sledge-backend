# Matchday recaps, rematches, competitions and parlay proposals

## How the flows work

- **Recap** shows finalized pools and settled parlays, the Matchday’s opted-in standings, and the change from the previous calendar-year standings. Members can export a PNG or copy the recap link. Private group links still require group access.
- **Full Matchday rematch** creates a new room and a checklist of confirmed pools and linked parlays from the source. A host chooses a new time or fixture, reviews each question and rule, and publishes each market through the existing wallet flow. Fresh markets must close by the new Matchday start. Historical positions, results and funds stay with the original markets. A confirmed market can be linked again after a connection error without signing another transaction.
- **Parlay proposals** let members suggest open pools from the group. A host selects 2–10 suggestions and publishes a fresh contest. The API verifies the confirmed contest’s ordered questions, rules and deadline against the selected pools. It records the source pool for each leg. The host resolves the parlay through its own result flow. Members can then open that contest in Shared Slips for the existing pick, approval and funding steps.
- **Competitions** let a host choose the Matchdays on a named leaderboard. Hosts can schedule multiple new rounds from a template and attach those rounds to the competition in the same operation. The board scores opted-in picks against finalized Yes/No outcomes. It ranks by accuracy, then by number of scored picks. Voided, proposed and disputed outcomes are excluded.
- **Pilot journeys** appear in Account → Operator tools. Set CONSUMER_ANALYTICS_MODE=pilot on a testnet backend. Existing operator access and participant consent still apply. Only aggregate counts are returned.

## Pilot metrics

| Metric | Eligible | Completed |
| --- | --- | --- |
| Invite to first prediction | Accepted group invitations from active, enrolled, consented pilot accounts, counted once per person and group | First positive confirmed pool stake, ticket purchase or ticket share in the same group at or after acceptance. The median uses completed journeys. |
| Shared ticket funding | Verified on-chain tickets with at least two owners, started by an eligible pilot account | The ticket is fully funded and locked on-chain. Missing chain records are shown separately. |
| Return for a second Matchday | Groups with a confirmed non-stream pool stake by an eligible pilot account on a Matchday that has started | An eligible pilot account has staked on a second distinct started Matchday in the group. |

## Release

1. Apply `social_0007_matchday_competitions` with the existing backend `pnpm migrate` workflow.
2. Deploy the backend with the new migration, then deploy the frontend from its matching branch.
3. During the combined hosted QA, use two wallets in a private group. Finalize a pool, export the recap, run it back and confirm the replacement markets link to the new room. Schedule two rounds into a competition, verify the standings, and have a member suggest pools that the host publishes. Complete the resulting Shared Slip with both wallets and verify the pilot counters using opted-in pilot accounts.

Local tests use an isolated database and browser chain fixtures. The [combined hosted two-wallet release test](COMBINED_TWO_WALLET_QA.md) is deferred until Operations PR #10 goes live.
