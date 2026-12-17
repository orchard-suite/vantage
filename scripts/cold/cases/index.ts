/** The cold reader's cases, by name. A new case is a file here and a line in this list. */
import type { ColdCase } from '../case.ts';
import firstVisit from './first-visit.ts';
import hubAsksDroppedWork from './hub-asks-dropped-work.ts';
import hubAsksOrphan from './hub-asks-orphan.ts';
import hubAsksPersonLine from './hub-asks-person-line.ts';
import hubAsksRecordNotAccepted from './hub-asks-record-not-accepted.ts';
import hubAsksRunEndedBadly from './hub-asks-run-ended-badly.ts';
import hubAsksStoppedGoal from './hub-asks-stopped-goal.ts';
import inboxPage from './inbox-page.ts';
import itemPageWithAQuestion from './item-page-with-a-question.ts';
import oldWhoOwnsCard from './old-who-owns-card.ts';
import todayPage from './today-page.ts';

export const CASES: Readonly<Record<string, ColdCase>> = {
  'first-visit': firstVisit,
  'hub-asks-dropped-work': hubAsksDroppedWork,
  'hub-asks-orphan': hubAsksOrphan,
  'hub-asks-person-line': hubAsksPersonLine,
  'hub-asks-record-not-accepted': hubAsksRecordNotAccepted,
  'hub-asks-run-ended-badly': hubAsksRunEndedBadly,
  'hub-asks-stopped-goal': hubAsksStoppedGoal,
  'inbox-page': inboxPage,
  'item-page-with-a-question': itemPageWithAQuestion,
  'old-who-owns-card': oldWhoOwnsCard,
  'today-page': todayPage,
};
