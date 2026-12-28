/**
 * What a new chat in the pane offers to start from, for each app that has a
 * list (VAN-5095). Each one leans on what the team holds in Vantage, which
 * the app's own assistant does not have, and only what this person's Sprout
 * can do is offered.
 */
import { useQuery } from '@tanstack/react-query';
import type { GoPoints } from '../../../hub/src/go/acts.ts';
import { OFFICE_READS_PATH, type OfficeReads } from '../../../hub/src/web/app-paths.ts';
import type { NewChatOffer } from '../chat/thread/new-chat-headline.tsx';
import type { Starter, Starters } from '../chat/thread/starters.tsx';
import { get } from '../lib/api.ts';
import type { DoorHost } from './door-host.ts';

/** About the email that is open. */
const EMAIL: readonly Starter[] = [
  { id: 'mail.known', title: 'What do we already know about this?', gives: 'Past decisions, open work, and earlier mail', prompt: 'What do we already know about this email? Check our decisions, our open work, and my earlier mail. Link each source.' },
  { id: 'mail.item', title: 'Make this a work item', gives: 'In the right project, linked to this email', prompt: 'Make a work item from this email, in the project it belongs to. Show it to me before you save it.' },
  { id: 'mail.reply', title: 'Draft a reply from our work', gives: 'Real dates and status, each with its source', prompt: 'Draft a reply to this email with the real dates and status from our work. Show me where each fact came from. Do not send it.' },
  { id: 'mail.owner', title: 'Who should handle this?', gives: 'Who owns this work, and a note to pass it on', prompt: 'Who should handle this email? Tell me who owns this work and why, and draft a note to pass it on.' },
];

/** About the person's day and work, with no email open. */
const DAY: readonly (Starter & { readonly needsMail?: true })[] = [
  { id: 'day.waits', title: 'What waits on me?', gives: 'Questions, reviews, and work that is due', prompt: 'What waits on me today? Check my work, my questions and reviews, and my mail. Put the most urgent first.' },
  { id: 'day.meeting', title: 'Get me ready for my next meeting', gives: 'What was decided, and what is still open', prompt: 'Get me ready for my next meeting: what we decided before, what is still open, and what each person there is waiting for.', needsMail: true },
  { id: 'day.mail', title: 'Which emails are about our work?', gives: "Today's mail, matched to open work items", prompt: "Which of today's emails are about our open work? Match each one to its work item and tell me what changed.", needsMail: true },
  { id: 'day.project', title: 'Where does a project stand?', gives: 'Done, next, and stuck, from live work items', prompt: 'Where does [project] stand? Tell me what is done, what is next, and what is stuck, from its work items.' },
];
const WAITS_NO_MAIL = 'What waits on me today? Check my work, my questions, and my reviews. Put the most urgent first.';

const listed = (all: readonly string[]): string => (all.length < 3 ? all.join(' and ') : `${all.slice(0, -1).join(', ')}, and ${all.at(-1)}`);

/** What Sprout reads for the person, in one or two lines. */
function readsLine(reads: OfficeReads): string {
  const own = [...(reads.mail ? ['mail', 'meetings'] : []), ...(reads.files ? ['files'] : [])];
  return `It reads your team's decisions and work in Vantage${own.length ? `, and your ${listed(own)}` : ''}.`;
}

/** Outlook's: about the open email when Sprout reads the person's mail, else about their day. */
export function outlookStarters(open: GoPoints | undefined, reads: OfficeReads): Starters {
  if (open?.mail && reads.mail) return { headline: 'Sprout knows our work,\nnot just this email', reads: readsLine(reads), about: open.subject ?? 'The open email', rows: EMAIL };
  const rows = reads.mail ? DAY : DAY.filter((s) => !s.needsMail).map((s) => (s.id === 'day.waits' ? { ...s, prompt: WAITS_NO_MAIL } : s));
  return { headline: 'Sprout knows our work,\nnot just your mail', reads: readsLine(reads), rows };
}

const KEPT = 'vantage.pane.reads';

/** What the hub last said the person's Sprout reads, so the pane's next opening draws at once. */
function keptReads(storage: Storage): OfficeReads | undefined {
  try {
    const v = JSON.parse(storage.getItem(KEPT) ?? 'null') as Partial<OfficeReads> | null;
    return typeof v?.mail === 'boolean' && typeof v.files === 'boolean' ? { mail: v.mail, files: v.files } : undefined;
  } catch {
    return undefined;
  }
}

/** What the pane's new chat offers, once a person is signed in; an app with no list keeps the chat's own heading. */
export function useStarters(door: DoorHost | undefined, signedIn: boolean, storage: Storage): NewChatOffer {
  const read = useQuery({
    queryKey: ['office-reads'],
    queryFn: async ({ signal }) => {
      const reads = await get<OfficeReads>(OFFICE_READS_PATH, signal);
      storage.setItem(KEPT, JSON.stringify(reads));
      return reads;
    },
    enabled: signedIn && door?.starters !== undefined,
    placeholderData: () => keptReads(storage),
    staleTime: Infinity,
    retry: 1,
  });
  if (!door?.starters) return undefined;
  if (!read.data && !read.isError) return 'reading';
  // A hub that does not answer leaves what it last said, and with nothing kept, what Vantage alone answers.
  return door.starters(read.data ?? keptReads(storage) ?? { mail: false, files: false });
}
