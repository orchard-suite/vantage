/**
 * The notes of a thing as its page draws them (VAN-5017): each note and
 * question once, by where it stands. What waits on someone comes first, then
 * what was settled and what came of it, then what only informs, each newest
 * first. A row says one line, its headline, and opens to every word said
 * under it. Work items, requests, goals, records, pages, and diagrams all
 * answer these rows, from the item's log (item-notes.ts) or from comments
 * (comment-notes.ts), so one component draws them all.
 */
import type { KeyLinks } from '@vantage/model';
import type { AgentShown } from '../auth/agent-shown.ts';
import { agentShort } from '../auth/agent-shown.ts';
import type { Audience, NoteFile } from '../tracking/audience.ts';
import { MENTION_TOKEN, type ProposedEdit } from '../comments.ts';
import type { SharedAnchor } from '../page-comments/locate.ts';
import type { Place } from '../page-comments/places.ts';
import { SECRET_TYPED, STEP_DONE, STEP_FOUND } from '../tracking/question-shape.ts';
import { bodyHtml, keyedHtml } from './decisions-page.ts';
import type { HistoryModel } from './item-history-model.ts';
import type { FileLookup } from './item-files.ts';
import type { AgentTurns } from './item-turns.ts';
import { ANSWER_MAX, headline } from './note-head.ts';
import { nameOf } from './people.ts';

/** Who wrote something: a person, an agent, the hub on proof, by a rule, or from the help pages, or a person in the tracker the work came from. */
export interface NoteWriter {
  readonly by: 'person' | 'agent' | 'proof' | 'rule' | 'help' | 'tracker';
  /** The person's address, the agent's label, or the tracker: what its face draws. */
  readonly who: string;
  /** The name it goes by: You for the reader. */
  readonly name: string;
  /** For an agent: how a page draws it. */
  readonly shown?: AgentShown;
  /** For a person in a tracker: the tracker's name. */
  readonly from?: string;
}

/** A name a note's words hold, and the person it stands for. */
export interface Named {
  readonly id: string;
  readonly label: string;
}

/** The part of its thing a note is on, and whether the thing still says it. */
export interface NotePart {
  readonly on: SharedAnchor;
  /** What the part reads as: the words, the boxes, the place on a slide. */
  readonly words: string;
  readonly place: Place | null;
}

/** A change to the thing's words that something said proposes, and where that stands. */
export interface NoteEdit extends ProposedEdit {
  readonly state: 'open' | 'accepted' | 'declined';
}

/** Someone outside a request a note went to by mail, by name or address, and whether it went. */
export interface MailedTo {
  readonly who: string;
  readonly state: 'waiting' | 'sent' | 'failed';
}

/** A reply that waits for a person's Send (VAN-3163 point 4). */
export interface DraftReply {
  /** Its words as the hub keeps them: what a Send says back, so nobody sends words they did not read. */
  readonly words: string;
  /** The same as a person changes them. */
  readonly edit: { readonly text: string; readonly names?: readonly Named[] };
  /** Whom it waits on before it may be sent, or who said no and why; none when it may go. */
  readonly waits?: string;
  /** The reader may send it, change it, and throw it away. */
  readonly may: boolean;
}

/** One thing said in a thread, as its source holds it. */
export interface Word {
  readonly id: string;
  readonly at: string;
  readonly writer: NoteWriter;
  /** The reader said it with their own hands. */
  readonly mine: boolean;
  /** As Markdown, each person it names as @Name. */
  readonly text: string;
  readonly names?: readonly Named[];
  /** An answer to the question, and the choice it picked. */
  readonly answer?: { readonly chose?: string };
  readonly edited?: boolean;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly first?: string;
  /** Its words as the reader may change them; none for a reader who may not. */
  readonly edit?: string;
  /** Taking it back leaves nobody's answer hanging. */
  readonly drop?: boolean;
  readonly audience?: Audience;
  /** Said by whoever asked for the request, in person: nobody is told that they read it. */
  readonly asker?: true;
  readonly files?: readonly NoteFile[];
  readonly proposes?: NoteEdit;
  /** Whom it went to by mail. */
  readonly mailed?: readonly MailedTo[];
  /** It came back by mail. */
  readonly outside?: true;
  readonly draft?: DraftReply;
  /** Who sent it to whoever asked, when it waited as a draft. */
  readonly sentBy?: NoteWriter;
}

/** A thread, whichever store it came from. */
export interface Talked {
  readonly id: string;
  /** Its place on the page, which a link to it names. */
  readonly anchor: string;
  readonly ask: boolean;
  readonly said: readonly Word[];
  /** Whom it waits on, in words, and whether that is the reader. */
  readonly waits?: { readonly says: string; readonly you: boolean; /** Sprout is writing the answer now. */ readonly sprout?: true; /** The reader's own chat, where Sprout stopped without an answer. */ readonly chat?: string };
  /** The addresses it goes to by mail. */
  readonly mailTo?: readonly string[];
  readonly settled?: { readonly by: NoteWriter; readonly at: string; readonly mine: boolean; readonly outcome?: string };
  /** How many earlier notes it stands in place of. */
  readonly replaced?: number;
  /** One agent's word to the next: the page folds it. */
  readonly work?: true;
  /** The boxes a comment points at, and the view it was written on. */
  readonly targets?: readonly string[];
  readonly view?: string;
  readonly part?: NotePart;
}

/** One thing said, as the opened note draws it. */
export interface NoteSaid {
  readonly id: string;
  readonly writer: NoteWriter;
  /** What it did, where it did more than speak. */
  readonly did?: 'asked' | 'answered' | 'settled';
  readonly at: string;
  /** Its words as HTML; empty when the row says them all. */
  readonly html: string;
  /** Its words as the reader may change them. */
  readonly edit?: { readonly text: string; readonly names?: readonly Named[] };
  readonly drop?: true;
  readonly audience?: Audience;
  /** Said by whoever asked for the request, in person: nobody is told that they read it. */
  readonly asker?: true;
  /** The files it names and does not draw, each with where it opens in place while its thing holds it. */
  readonly files?: readonly (NoteFile & { readonly href?: string })[];
  readonly proposes?: NoteEdit;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly first?: string;
  /** Whom it went to by mail, in words: one line for each way it stands. */
  readonly mailed?: readonly string[];
  /** It came back by mail. */
  readonly outside?: true;
  readonly draft?: DraftReply;
  /** Who sent it to whoever asked, when it waited as a draft: their name, as a sentence holds it. */
  readonly sentBy?: string;
}

export type NoteGroup = 'open' | 'settled' | 'notes' | 'work';

export interface NoteRow {
  readonly id: string;
  readonly anchor: string;
  readonly group: NoteGroup;
  /** It waits on the reader, or nobody has answered it. */
  readonly yours: boolean;
  /** The question or the note an outcome settled, over that outcome. */
  readonly asked?: string;
  readonly head: string;
  readonly sub?: string;
  readonly at: string;
  /** When someone other than the reader last wrote in it. */
  readonly newAt?: string;
  readonly said: readonly NoteSaid[];
  /** A question that waits on its answer: the card answers it, so its row does not settle it. */
  readonly ask: boolean;
  /** The addresses the thread goes to by mail, which an answer may go to again. */
  readonly mailTo?: readonly string[];
  readonly targets?: readonly string[];
  readonly view?: string;
  readonly part?: NotePart;
  /** Sprout is writing an answer: the page looks again until it is there. */
  readonly sprout?: true;
  /** The reader's own chat, where Sprout stopped without an answer. */
  readonly chat?: string;
}

/** Whom the box that writes a note writes to. */
export interface NoteWrite {
  /** A note; on a request, one that asks who it is for, or its asker's own. */
  readonly as: 'note' | 'asks' | 'own';
  /** On a request, whoever asked for it can be asked a question, which waits for their answer. */
  readonly ask?: true;
  /** Who will read it, said before it is written. */
  readonly reach?: string;
  /** It goes to the agent that works the item, or its next run. */
  readonly to?: 'run';
  /** The reader may send a note by mail to people outside the request. */
  readonly mails?: true;
}

export interface NotesModel {
  /** Which routes its writes go to: an item's notes, or comments. */
  readonly port: 'item' | 'comments';
  readonly api: string;
  readonly rows: readonly NoteRow[];
  /** What the section says while nobody has read it: what waits, or that nothing does. */
  readonly says?: string;
  readonly write?: NoteWrite;
  /** When the reader last opened the page before now; none on a first visit. */
  readonly since?: string;
  /** The reader may accept a change a note proposes. */
  readonly canEdit?: true;
  readonly turns?: AgentTurns;
  readonly history?: HistoryModel;
}

/** Words with each person they name as @Name, and whose name each is, so an edit gives them back. */
export function namedWords(text: string, labels: ReadonlyMap<string, string>): { readonly text: string; readonly names: readonly Named[] } {
  const names = new Map<string, Named>();
  const said = text.replace(MENTION_TOKEN, (_, id: string) => {
    const label = nameOf(labels.get(id) ?? id);
    names.set(id, { id, label });
    return `@${label}`;
  });
  return { text: said, names: [...names.values()] };
}

const plural = (n: number): string => (n === 1 ? '' : 's');
/** A writer in the middle of a sentence: a person by their first name, an agent by its own. */
export const shortName = (w: NoteWriter): string => (w.by === 'agent' ? agentShort(w.shown ?? {}) : w.by === 'person' && w.name !== 'You' ? w.name.split(' ')[0]! : w.name);
/** The same, where it does not start one. */
const midName = (w: NoteWriter): string => shortName(w).replace(/^You$|^An (?=agent$)/, (x) => x.toLowerCase());

/** What a person typed as a secret never reaches a page; that they did, does. */
const secret = (w: Word): string | undefined => (w.text.startsWith(SECRET_TYPED) ? `${w.writer.name} typed the secret for the agent.` : undefined);

/** Who reads a note on a request, or that whoever asked for it wrote it. */
const readBy = (w: Pick<Word, 'audience' | 'asker'>): string => (w.asker ? 'From the asker' : w.audience === 'public' ? 'The asker reads this' : w.audience ? 'The team reads this' : '');

const MAILED: readonly (readonly [MailedTo['state'], (who: string) => string])[] = [
  ['sent', (who) => `Emailed to ${who}`],
  ['waiting', (who) => `On its way by email to ${who}`],
  ['failed', (who) => `The email to ${who} did not go out`],
];

/** Whom words went to by mail, one line for each way the mails stand. */
function mailedSays(to: readonly MailedTo[]): string[] {
  return MAILED.flatMap(([state, says]) => {
    const who = [...new Set(to.filter((m) => m.state === state).map((m) => m.who))];
    return who.length ? [says(who.length < 2 ? who[0]! : `${who.slice(0, -1).join(', ')} and ${who.at(-1)}`)] : [];
  });
}

function subOf(t: Talked): string | undefined {
  if (t.waits) return t.waits.says;
  if (t.settled) return undefined;
  const [first, ...more] = t.said;
  const parts = [
    first!.writer.from ? `${first!.writer.name}, in ${first!.writer.from}` : '',
    ...(t.said.some((w) => w.mailed) ? mailedSays(t.said.flatMap((w) => w.mailed ?? [])) : [readBy(first!)]),
    more.length === 1 ? `1 reply, from ${midName(more[0]!.writer)}` : more.length ? `${more.length} replies, the last from ${midName(more.at(-1)!.writer)}` : '',
    t.replaced ? `Takes the place of ${t.replaced} earlier note${plural(t.replaced)}` : '',
    first!.edited ? 'Edited' : '',
    first!.files?.length ? `${first!.files.length} file${plural(first!.files.length)}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join('. ') : undefined;
}

/** A thread as its row, and what the row opens to; `attached` finds a file its words draw. */
export function noteRow(t: Talked, keys: KeyLinks, attached?: FileLookup): NoteRow {
  /** The files each word's text draws, which are not named again under it. */
  const drawn = new Map<string, Set<string>>();
  const htmlOf = (w: Word): string => {
    const seen = new Set<string>();
    drawn.set(w.id, seen);
    return bodyHtml(`note-${w.id}`, secret(w) ?? w.text, keys, attached && ((name) => {
      const f = attached(name);
      if (f) seen.add(f.id);
      return f;
    }));
  };
  const filesOf = (w: Word): NonNullable<NoteSaid['files']> => (w.files ?? []).filter((f) => !drawn.get(w.id)?.has(f.id)).map((f) => {
    const href = attached?.(f.id)?.href;
    return { ...f, ...(href ? { href } : {}) };
  });
  const line = (text: string): string => keyedHtml(text, keys).replace(/<a [^>]*>|<\/a>/g, '');
  const [first, ...rest] = t.said;
  const group: NoteGroup = t.work ? 'work' : t.waits ? 'open' : t.settled ? 'settled' : 'notes';
  const top = headline(htmlOf(first!), t.ask);
  const answered = t.said.findLast((w) => w.answer);
  const words = answered && !answered.answer!.chose && answered.text ? headline(htmlOf(answered), false, ANSWER_MAX) : undefined;
  const files = answered?.files?.length ?? 0;
  /** What came of it, in the words of whoever settled it. */
  const outcome = (): string | undefined => {
    if (t.settled?.outcome) return line(t.settled.outcome);
    if (!answered) return undefined;
    const chose = answered.answer!.chose;
    if (chose === STEP_DONE) return `${line(answered.writer.name)} did it`;
    if (chose === STEP_FOUND) return 'Vantage found it done';
    if (chose) return line(chose);
    return words?.head ?? (files ? `Answered with ${files === 1 ? 'a picture' : `${files} pictures`}` : 'Answered');
  };
  const came = group === 'settled' ? outcome() : undefined;
  const settled = t.settled;
  const saidOf = (w: Word, i: number): NoteSaid => {
    // The row already says the first line of what was said, and an answer in words is the row's own headline.
    const html = i === 0 ? top.rest : w === answered && words && came === words.head ? words.rest : w.text ? htmlOf(w) : '';
    const files = filesOf(w);
    return {
      id: w.id,
      writer: w.writer,
      ...(i === 0 && t.ask ? { did: 'asked' as const } : w.answer ? { did: 'answered' as const } : {}),
      at: w.at,
      html,
      ...(w.edit !== undefined ? { edit: { text: w.edit, ...(w.names?.length ? { names: w.names } : {}) } } : {}),
      ...(w.edit !== undefined && w.drop !== false ? { drop: true as const } : {}),
      ...(w.audience ? { audience: w.audience } : {}),
      ...(w.asker ? { asker: true as const } : {}),
      ...(files.length ? { files } : {}),
      ...(w.proposes ? { proposes: w.proposes } : {}),
      ...(w.first ? { first: w.first } : {}),
      ...(w.mailed ? { mailed: mailedSays(w.mailed) } : {}),
      ...(w.outside ? { outside: true as const } : {}),
      ...(w.draft ? { draft: w.draft } : {}),
      ...(w.sentBy ? { sentBy: w.sentBy.name.replace(/^You$/, 'you') } : {}),
    };
  };
  const said = [first!, ...rest].map(saidOf);
  // A settling in words is the last thing said; one that only closed the thread says who did, too.
  if (settled && !(answered && !settled.outcome)) said.push({ id: `${t.id}-settled`, writer: settled.by, did: 'settled', at: settled.at, html: '' });
  const others = [...t.said.filter((w) => !w.mine).map((w) => w.at), ...(settled && !settled.mine ? [settled.at] : [])].sort();
  const sub = subOf(t);
  return {
    id: t.id,
    anchor: t.anchor,
    group,
    yours: t.waits?.you ?? false,
    ...(came ? { asked: top.head } : {}),
    head: came ?? top.head,
    ...(sub ? { sub } : {}),
    at: settled?.at ?? first!.at,
    ...(others.length ? { newAt: others.at(-1)! } : {}),
    said,
    ask: t.ask && !settled,
    ...(t.mailTo?.length ? { mailTo: t.mailTo } : {}),
    ...(t.targets?.length ? { targets: t.targets } : {}),
    ...(t.view ? { view: t.view } : {}),
    ...(t.part ? { part: t.part } : {}),
    ...(t.waits?.sprout ? { sprout: true as const } : {}),
    ...(t.waits?.chat ? { chat: t.waits.chat } : {}),
  };
}

/** What a section of notes says in few words: how many wait on the reader, how many wait on anyone, or that none does. */
export function notesSay(rows: readonly Pick<NoteRow, 'group' | 'yours'>[]): string | undefined {
  const open = rows.filter((r) => r.group === 'open');
  const yours = open.filter((r) => r.yours).length;
  if (yours) return `${yours} wait${yours === 1 ? 's' : ''} on you`;
  return open.length ? `${open.length} open` : rows.some((r) => r.group !== 'work') ? 'Nothing open' : undefined;
}
