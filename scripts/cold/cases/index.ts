/** The cold reader's cases, by name. A new case is a file here and a line in this list. */
import type { ColdCase } from '../case.ts';
import firstVisit from './first-visit.ts';
import goalsPage from './goals-page.ts';
import guidePage from './guide-page.ts';
import hubAsksApprove from './hub-asks-approve.ts';
import hubAsksDroppedParts from './hub-asks-dropped-parts.ts';
import hubAsksDroppedWork from './hub-asks-dropped-work.ts';
import hubAsksNoAnswer from './hub-asks-no-answer.ts';
import hubAsksOrphan from './hub-asks-orphan.ts';
import hubAsksPersonLine from './hub-asks-person-line.ts';
import hubAsksRecordNotAccepted from './hub-asks-record-not-accepted.ts';
import hubAsksActionEndedBadly from './hub-asks-action-ended-badly.ts';
import hubAsksReply from './hub-asks-reply.ts';
import hubAsksRunEndedBadly from './hub-asks-run-ended-badly.ts';
import hubAsksAnswered from './hub-asks-answered.ts';
import hubAsksSolved from './hub-asks-solved.ts';
import hubAsksStart from './hub-asks-start.ts';
import hubAsksStoppedGoal from './hub-asks-stopped-goal.ts';
import hubAsksUnchecked from './hub-asks-unchecked.ts';
import inboxPage from './inbox-page.ts';
import itemPageWithAQuestion from './item-page-with-a-question.ts';
import libraryPage from './library-page.ts';
import myWorkPage from './my-work-page.ts';
import oldWhoOwnsCard from './old-who-owns-card.ts';
import paddedCard from './padded-card.ts';
import recordPage from './record-page.ts';
import spaceOverviewPage from './space-overview-page.ts';
import sprintReviewCard from './sprint-review-card.ts';
import startCardInPlainWords from './start-card-in-plain-words.ts';
import stepAMachineCanDo from './step-a-machine-can-do.ts';
import stepThatAsksForACheck from './step-that-asks-for-a-check.ts';
import stepWrittenForAnAgent from './step-written-for-an-agent.ts';
import todayPage from './today-page.ts';
import workListPage from './work-list-page.ts';

export const CASES: Readonly<Record<string, ColdCase>> = {
  'first-visit': firstVisit,
  'goals-page': goalsPage,
  'guide-page': guidePage,
  'hub-asks-approve': hubAsksApprove,
  'hub-asks-dropped-parts': hubAsksDroppedParts,
  'hub-asks-dropped-work': hubAsksDroppedWork,
  'hub-asks-no-answer': hubAsksNoAnswer,
  'hub-asks-orphan': hubAsksOrphan,
  'hub-asks-person-line': hubAsksPersonLine,
  'hub-asks-record-not-accepted': hubAsksRecordNotAccepted,
  'hub-asks-action-ended-badly': hubAsksActionEndedBadly,
  'hub-asks-reply': hubAsksReply,
  'hub-asks-run-ended-badly': hubAsksRunEndedBadly,
  'hub-asks-answered': hubAsksAnswered,
  'hub-asks-solved': hubAsksSolved,
  'hub-asks-start': hubAsksStart,
  'hub-asks-stopped-goal': hubAsksStoppedGoal,
  'hub-asks-unchecked': hubAsksUnchecked,
  'inbox-page': inboxPage,
  'item-page-with-a-question': itemPageWithAQuestion,
  'library-page': libraryPage,
  'my-work-page': myWorkPage,
  'old-who-owns-card': oldWhoOwnsCard,
  'padded-card': paddedCard,
  'record-page': recordPage,
  'space-overview-page': spaceOverviewPage,
  'sprint-review-card': sprintReviewCard,
  'start-card-in-plain-words': startCardInPlainWords,
  'step-a-machine-can-do': stepAMachineCanDo,
  'step-that-asks-for-a-check': stepThatAsksForACheck,
  'step-written-for-an-agent': stepWrittenForAnAgent,
  'today-page': todayPage,
  'work-list-page': workListPage,
};
