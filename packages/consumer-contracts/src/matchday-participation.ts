export type Rsvp = "going" | "maybe";
export type ReminderLead = 15 | 30 | 60;
export type MatchdayParticipation = {
  rsvp: Rsvp | null;
  leadMinutes: ReminderLead | null;
  attendees: { userId: string; displayName: string; rsvp: Rsvp }[];
  poolReminders: { poolId: string; leadMinutes: ReminderLead }[];
  remindersEnabled: boolean;
};
