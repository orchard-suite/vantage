/**
 * A space's whole Playbook as it stands now (VAN-3223): each question with
 * the answer the desk works by, whether its people gave it, and who did. A
 * question nobody answered stands on its usual answer, and one the space's
 * settings answer stands on the settings.
 */
import type { Db } from '../../db/db.ts';
import { workspaceById } from '../../workspace-by-id.ts';
import { handsOf, type DeskHand } from '../hand.ts';
import type { Place } from './decide.ts';
import { answersIn, givenIn } from './answers.ts';
import { asked, PARTS, QUESTIONS, wholeAnswer, type Answer, type NameOf, type Part, type PlaybookQuestion } from './questions.ts';
import { asksAll, ownTime } from './settings.ts';

/** How one question stands. */
export interface Stand {
  readonly q: PlaybookQuestion;
  readonly answer: Answer;
  /** Its people answered it here, or in the space's settings. */
  readonly decided: boolean;
  /** The settings say what no choice does: one time for everyone, which the answer then holds, or a time for each group, in words. */
  readonly own?: { readonly each?: string };
  /** Who gave the answer that stands, and when. */
  readonly by?: string;
  readonly at?: string;
}

export interface Book {
  readonly parts: readonly { readonly part: Part; readonly stands: readonly Stand[] }[];
  readonly people: readonly DeskHand[];
  readonly name: NameOf;
}

/** The answer with the choices a space with no desk is not offered left out. */
const offered = (q: PlaybookQuestion, a: Answer, desk: boolean): Answer => (desk ? a : { ...a, pick: a.pick.filter((id) => !q.choices.find((c) => c.id === id)?.desk) });

export async function bookOf(db: Db, orgId: string, place: Pick<Place, 'id' | 'desk'>): Promise<Book> {
  const [{ answers, calendar }, given, everyone, space, people] = await Promise.all([answersIn(db, orgId, place.id), givenIn(db, orgId, place.id), place.desk ? asksAll(db, orgId, place.id) : Promise.resolve(true), workspaceById(db, place.id), place.desk ? handsOf(db, place.id) : Promise.resolve([])]);
  const stand = (q: PlaybookQuestion): Stand => {
    const gave = given.get(q.id);
    const own = ownTime(space, calendar.dayHours, q.id);
    const held = q.id === 'who-asks' ? { pick: [everyone ? 'everyone' : 'named'], with: {} } : answers.get(q.id);
    const whole = offered(q, wholeAnswer(q, held), place.desk);
    const answer = own && 'all' in own ? { ...whole, pick: [own.all] } : whole;
    // The settings may have moved on from what somebody answered here, and then nobody here gave what stands.
    const theirs = gave !== undefined && own === undefined && held !== undefined && held.pick.join() === gave.answer.pick.join();
    return { q, answer, decided: q.id === 'who-asks' ? theirs || !everyone : held !== undefined || own !== undefined, ...(own ? { own: 'each' in own ? own : {} } : {}), ...(theirs ? { at: gave.at, ...(gave.by ? { by: gave.by } : {}) } : {}) };
  };
  const names = new Map(people.map((h) => [h.id, h.name]));
  return {
    parts: PARTS.filter((part) => place.desk || part.everyone).map((part) => ({ part, stands: QUESTIONS.filter((q) => q.part === part.n && asked(q, place.desk)).map(stand) })),
    people,
    name: (id) => names.get(id) ?? 'someone who left the desk',
  };
}

/** Every question, in the order of the parts. */
export const standsOf = (b: Book): readonly Stand[] => b.parts.flatMap((x) => x.stands);

/** How one question stands, as the team reads it. */
export const saysOf = (s: Stand, b: Book): string => (s.own?.each ? `Each group has a time of its own. ${s.own.each}.` : s.q.team(s.answer, b.name));

/** Where a part stands: all of it decided, waiting for the one who runs the desk, or working on usual answers. */
export const partState = (stands: readonly Stand[]): 'decided' | 'yours' | 'usual' => (stands.every((s) => s.decided) ? 'decided' : stands.some((s) => !s.decided && s.q.yours) ? 'yours' : 'usual');

const WORDS_A_MINUTE = 200;
/** What picking an answer takes once it is read. */
const PICK_MINUTES = 1 / 3;

/** About how long these questions take to read and answer. */
export function minutesFor(questions: readonly PlaybookQuestion[]): number {
  const words = questions.flatMap((q) => [q.ask, q.why, q.kept, ...q.choices.flatMap((c) => [c.label, c.line]), ...q.details.map((d) => d.label)].join(' ').split(/\s+/)).length;
  return Math.max(1, Math.round(words / WORDS_A_MINUTE + questions.length * PICK_MINUTES));
}
