# Matchday RSVPs, reminders and calendar export

Members can mark Going or Maybe on a scheduled matchday and clear their response. Group members can see attendance; each member's reminder settings are private. A member can opt in 15, 30 or 60 minutes before a matchday starts or a pool closes.

| Route under `/api/v1` | Behavior |
| --- | --- |
| GET /groups/:groupId/matchdays/:roomId/participation | Returns attendees, the viewer's RSVP, matchday and pool reminder settings, and whether reminders are enabled in Account. |
| PATCH /groups/:groupId/matchdays/:roomId/participation | Accepts exactly one of `{rsvp: "going" or "maybe" or null}` or `{leadMinutes: 15 or 30 or 60 or null}`. Null clears the value. |
| PATCH /groups/:groupId/matchdays/:roomId/participation/pools/:poolId | Accepts `{leadMinutes}` with the same values. Setting a reminder requires a published pool in this matchday that still accepts entries on-chain. |

Activity resolves due reminders when the app reads the feed. It honors the account's notifications and Matchday and closing reminders settings. A start or deadline notice is actionable until its event begins or its entries close. Moving a matchday recalculates its start reminder and posts the latest schedule change for people who had already RSVPed or followed the matchday. Independent on-chain pool deadlines are checked against chain state, including closure before the recorded deadline. Activity uses stable keys within a schedule so repeated reads preserve read state.

Calendar export creates an `.ics` file with a stable UID and a versioned schedule. Import the newest file after a change. Calendar behavior when an existing event has the same UID depends on the calendar client. The export includes the Matchday link for reopening the current schedule.

## Release and hosted QA

Apply `social_0006_matchday_participation` to the target database before deployment using the migration owner. Deploy the backend before the frontend. This uses the existing Activity and Matchday services, independent of Operations PR #10. It requires no scheduled job.

- Verify two accounts can RSVP and see each other's attendance, and a nonmember cannot read the roster.
- Opt into a matchday start and a pool deadline reminder. Move the matchday, check the updated time and direct Activity links, and confirm the original reminder clears. Close the pool early and confirm its deadline reminder clears.
- Export before and after the edit and verify the start, UID and sequence in both files. Turn reminders off or opt out and verify the applicable notices are suppressed.
