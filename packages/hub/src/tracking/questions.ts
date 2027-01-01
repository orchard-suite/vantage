/**
 * A question is a fact on an item, never a state (VAN-3137). Asking adds
 * an `asked` event and answering an `answered` one; neither moves the
 * item, so it keeps its state, its place in the order, and its proof
 * moves while a person thinks. Any kind asks, in any state. The open
 * questions fold onto the item, and the Desk, the queue, the turn, and
 * the waiting fact read them there.
 */
import { linkPlaces } from '../web/places.ts';
import { refuseSentNowhere } from './sent-nowhere.ts';
import { PLAIN_SHAPE, plainFaults, plainText, readPlain } from './explain-words.ts';
import { requireWholeGround } from './ruling-ground.ts';
import { CHOICE_LINE_MAX, FIELDS_MAX, FIELDS_SEND, QuestionFieldsSchema, STEP_LINE_MAX, fieldValues, type GrantAct, type HeldStepNeeds, type QuestionField } from '@vantage/mcp';
import { GRANT_WORDS } from '../grants/acts.ts';
import { tooLong } from '@vantage/model/too-long';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { HttpError, badRequest, forbidden } from '../http.ts';
import { randomId } from '../crypto.ts';
import { rootOf, type KindDef } from './kinds.ts';
import { membersOf, namedBy } from './gate.ts';
import { NOTE_MAX, QUESTION_MAX, type Choice, type EventData, type ItemState, type Owner, type Question, type QuestionShape } from './state.ts';
import type { StartAsk } from './question-shape.ts';
import { ASKS, DECLINE, headOf, STEP_DONE, STEP_FOUND, STEP_NOT_NEEDED, VERIFY_ANYWAY, type Asks, type HubQuestion, type StepSaid } from './question-shape.ts';
import { thingName } from './event-text.ts';
import { findItem, findReadable, requireNotManaged, requireNotStake, requireWorker } from './access.ts';
import { requirePerson } from './apps.ts';
import { append, HUB } from './store.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';
import { askingSide, isPlain } from './still-asked.ts';
import { START_AGAIN } from '../catalog/runs.ts';
import { startedByAnswer } from './fulfil.ts';
import { TRY_AGAIN } from './hub-questions.ts';
import { gateAnswered, mayTryAgain } from './start-asks.ts';
import { approvalAnswered } from './approvals.ts';
import type { CommentPicture } from '../page-comments/contract.ts';
import { answerStarts } from './answer-starts.ts';
import { answerPass } from './answer-go.ts';
import { answeredIn, chatThatAsked, sendAnswer, turnChat, type AnsweredData, type AskingChat } from '../sprout/answer-back.ts';
import { landPictures, withPictures } from './answer-pictures.ts';
import type { StepLook } from './step-checks.ts';
import { recordMiss, writerOf } from './card-misses.ts';
import { keysIn } from '@vantage/model';
import { asksHard } from '../writing/on-write.ts';
import { linkKeys, linksFor, titleKeys } from '../text/links.ts';
import { keepStart, START_SHAPE, startShapeOf, type StartInput } from './start-ask.ts';

/** The most answers a question offers, and the longest one. */
export const OPTIONS_MAX = 8;
export const OPTION_MAX = 120;

/** A question's options, checked: two to eight distinct answers of a line each; none when it offers none. */
export function optionsOf(options: readonly string[] | undefined): readonly string[] | undefined {
  if (options === undefined || options.length === 0) return undefined;
  const out = options.map((o) => o.trim());
  if (out.length < 2 || out.length > OPTIONS_MAX) throw badRequest(`a question offers 2 to ${OPTIONS_MAX} answers, or none`);
  const rule = `each answer a question offers is one line of 1 to ${OPTION_MAX} characters`;
  const long = out.find((o) => o.length > OPTION_MAX);
  if (long !== undefined) throw badRequest(tooLong('answer', long.length, rule));
  if (out.some((o) => !o || o.includes('\n'))) throw badRequest(rule);
  if (new Set(out).size !== out.length) throw badRequest('the answers a question offers differ from each other');
  return out;
}

/** A question's header, and a choice's line, at their longest. */
export const HEADER_MAX = 40;
export const LINE_MAX = 200;

/** The shape a question takes (VAN-3142), as the refusals name it. */
export const ASK_SHAPE = `header: the ask in at most ${HEADER_MAX} characters; why: one line of at most ${LINE_MAX} that says what the answer unblocks now; the question; then choices: [{label, line, pick?, because?}], 2 to ${OPTIONS_MAX}, each label one line of 1 to ${OPTION_MAX} characters and each line one line of 1 to ${CHOICE_LINE_MAX} that says what it does and costs, with exactly one pick (at least one with multi: true) whose because says in one line why you pick it; or words: true when the answer is a fact only the person holds; or fields: [{name, label, kind?, optional?, hint?}], 1 to ${FIELDS_MAX}, with send: the button's words, when the fact is values the work writes somewhere (guide#agents-on-items, VAN-3147, ORC-2007)`;

/** A choice as an asker sends it. */
export interface ChoiceInput {
  readonly label: string;
  readonly line: string;
  readonly pick?: boolean | undefined;
  readonly because?: string | undefined;
}

/** What an ask sends beside its words: the chat's question shape (VAN-3142). */
export interface AskShape {
  readonly header?: string | undefined;
  readonly why?: string | undefined;
  readonly choices?: readonly ChoiceInput[] | undefined;
  readonly multi?: boolean | undefined;
  readonly words?: boolean | undefined;
  /** In place of choices and words: the values a fact only the person holds is given as (ORC-2007 point 3). Sending them is the yes. */
  readonly fields?: readonly QuestionField[] | undefined;
  /** With fields: the send button's words, which say what sending agrees to, such as "Save the recipients". */
  readonly send?: string | undefined;
  /** Which of the things an agent may ask this is (VAN-3186, ORC-2007): required of an agent. */
  readonly asks?: Asks | undefined;
  /** The ask rewords an open question in place (VAN-3147): true for the newest one the caller's side asked, or its id. */
  readonly reword?: string | true | undefined;
  /** The words are the explanation of the newest open question the caller's side asked (VAN-0014 point 7): kept on its card, and the question stays open. A step's title or id in place of true: the words explain that step: what it asks, how to do it, and why it is still needed. */
  readonly explain?: boolean | string | undefined;
  /** It is a Start card (VAN-3201): the work the item waits on, which another job owes; the hub writes its header and choices. */
  readonly work?: StartInput | undefined;
}

/** The longest explanation a card keeps: it is read on a phone. */
export const EXPLAIN_MAX = 1_200;

/** The asking side explains its own open question, after its person pressed Explain: the newest, or the step it names, where the words are why that step is still needed. Nothing moves, and the question still waits on its answer. */
async function explainOwn(ctx: AppContext, p: Principal, ref: string, text: string, key: string | undefined, which?: string): Promise<WriteAnswer> {
  if (text.length > EXPLAIN_MAX) throw badRequest(`an explanation is at most ${EXPLAIN_MAX} characters: write ${PLAIN_SHAPE}`);
  const plain = readPlain(text);
  if (!plain) throw badRequest(`an explanation is ${PLAIN_SHAPE}`);
  const f = await findItem(ctx, p, ref);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const mine = [...s.questions].reverse().filter((x) => askingSide(x, s, p));
    const want = which?.trim().toLowerCase();
    const old = want ? mine.find((x) => x.id === which?.trim() || headOf(x.text).toLowerCase() === want) : mine[0];
    if (!old) throw new HttpError(409, want ? `${s.key} has no open step "${which}" your side asked. Your side's open ones: ${mine.map((x) => `"${headOf(x.text)}"`).join('; ') || 'none'}` : `${s.key} has no open question your side asked`);
    const faults = plainFaults(plain, old.step ? 0 : (old.choices ?? old.options ?? []).length);
    if (faults.length) throw badRequest(`explain it like your person is five. ${faults.join('; ')}`);
    // On a card of steps each step is explained by name: true would explain only the newest, and leave the rest unsaid.
    if (old.step && !want && mine.filter((x) => x.step).length > 1) throw badRequest(`${s.key} has ${mine.filter((x) => x.step).length} open steps your side asked; explain each by its title: explain: "<title>". Withdraw one that is no longer needed. They are: ${mine.filter((x) => x.step).map((x) => `"${headOf(x.text)}"`).join('; ')}`);
    return { events: [{ id: s.id, data: { type: 'explained', asked: old.id, text: plainText(plain), by: 'agent' } }], line: old.step ? `${s.key}: your explanation of "${headOf(old.text)}" is on its row; the step stays open` : `${s.key}: your explanation is on its card; the question stays open and still waits on the answer`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** A question as every surface draws it with the chat's question card: an old question's bare labels are choices with no line. */
export interface QuestionCard {
  readonly id: string | null;
  readonly header: string;
  readonly why?: string | undefined;
  readonly text: string;
  readonly choices: readonly Choice[];
  readonly multi: boolean;
  /** A question that asks for values (ORC-2007 point 3): the boxes the card draws above its send button. */
  readonly fields?: readonly QuestionField[] | undefined;
  /** A step the person does: its one choice says they did it (VAN-3188). */
  readonly step?: true | undefined;
  /** On a step: every open step on the item that asks the reader, oldest first, each with its own button; the card is one for all of them. */
  readonly steps?: readonly StepCard[] | undefined;
  /** What the hub found done by itself among the steps asked beside these, as each check's own words: its person is not asked for them. */
  readonly found?: readonly string[] | undefined;
  /** What happened on the item that led here, in the hub's words (VAN-0014 point 2). */
  readonly before?: string | undefined;
  /** What an answer in the reader's own words starts. */
  readonly then?: string | undefined;
  /** What stays stuck with no answer. */
  readonly silent?: string | undefined;
  /** What its Explain shows (VAN-0014 point 7): the words, or that its agent is writing them. */
  readonly explained?: Explained | undefined;
  /** The card's other two ways out beside an answer: where Explain is pressed, where leaving for a conversation is counted, and the item Something else takes there. */
  readonly ways?: { readonly explain: string; readonly back: string; readonly item: string } | undefined;
  /** A Start card (VAN-3201): the work it files and starts on its person's press, which they may change first, the templates they may start it on, and where it lands. */
  readonly start?: StartCard | undefined;
}

/** A Start card's work as its reader may change it before Start. */
export interface StartCard extends StartAsk {
  /** The agent templates the reader may start it on, by name and title; empty while the catalog does not answer. */
  readonly templates: readonly { readonly name: string; readonly title: string }[];
  /** The list it is filed in, by name. */
  readonly lands?: string | undefined;
}

/** One step on a step card: its question, its words, why only the person can do it, and the act a grant would hand their agents. */
export interface StepCard {
  readonly id: string;
  readonly text: string;
  readonly needs?: HeldStepNeeds | undefined;
  /** Why no tool can do the act, on a step of the body, a sign-in, or another human. */
  readonly because?: string | undefined;
  /** The act, with its words, when a person may grant it to their agents. */
  readonly act?: { readonly act: GrantAct; readonly words: string } | undefined;
  /** Why it came after the person did this run's earlier steps. */
  readonly late?: string | undefined;
  /** Why no machine can see whether it is done, so its person's word ends it. */
  readonly unseen?: string | undefined;
  /** What the agent runs itself after the press. */
  readonly verify?: string | undefined;
  /** What the hub last saw of it, when it says how the hub can tell it is done: its person's word ends it only where the hub cannot see. */
  readonly look?: StepLook | undefined;
  /** What the asking side said of it since its person pressed Explain: what it asks and why it is still needed, or, from Sprout, why it may not be. */
  readonly said?: StepSaid | undefined;
  /** A person asked for it, where most are asked by an agent. */
  readonly byPerson?: true | undefined;
  /** A report that a thing it watches changed, where the hub cannot read the thing: when, who reported it, and the thing by its name. */
  readonly heard?: { readonly at: string; readonly by: string; readonly thing: string } | undefined;
}

/** The open steps on an item that ask this person, oldest first, as a step card lists them. */
export function stepsFor(s: Pick<ItemState, 'questions'>, who: { readonly userId: string; readonly teamIds: readonly string[] }): StepCard[] {
  return s.questions.filter((q) => q.step && asks(q, who)).map((q) => ({ id: q.id, text: q.text, ...(q.needs ? { needs: q.needs } : {}), ...(q.because ? { because: q.because } : {}), ...(q.act ? { act: { act: q.act, words: GRANT_WORDS[q.act] } } : {}), ...(q.late ? { late: q.late } : {}), ...(q.unseen ? { unseen: q.unseen } : {}), ...(q.verify ? { verify: q.verify } : {}), ...(q.said ? { said: q.said } : {}), ...(q.agent ? {} : { byPerson: true as const }), ...(q.heard ? { heard: { at: q.heard.at, by: q.heard.by, thing: thingName(q.heard.thing) } } : {}) }));
}

/** What a card shows of its Explain: the words and who wrote them, who is writing them now (the agent working the item, or Sprout), or that Sprout could not. */
export interface Explained {
  readonly text?: string;
  readonly by?: 'sprout' | 'agent';
  readonly writing?: 'sprout' | 'agent';
  readonly failed?: true;
  /** On a card of steps, since the newest press: what the hub's look and the asking side did. */
  readonly steps?: StepsExplained;
}

/** What a press of Explain on a card of steps has done so far (VAN-0014 points 6 and 7, for steps), in the hub's own words, counted from the item's events since the press. */
export interface StepsExplained {
  /** Who explained, once the press is done: the block's title. */
  readonly head?: string;
  /** What the look found and what is left; while someone still writes, who is looking and what they will say. */
  readonly body: string;
  /** What happens to the steps left, once the press is done. */
  readonly foot?: string;
  /** The steps taken back since the press: who took them back, and each with why. */
  readonly back?: { readonly summary: string; readonly items: readonly string[] };
  /** Nobody is still writing: the card reads itself again. */
  readonly done: boolean;
}

/** A question card a page draws: where its answer goes, and what answering causes, when the hub can say. */
/** A choice as a card offers it: one may take the reader's words with it as its note, and one may be made on another system's page. */
export interface CardChoice extends Choice {
  readonly note?: 'needed' | 'optional';
  readonly href?: string;
}

export interface AskCard extends QuestionCard {
  readonly api: string;
  readonly outcome?: { readonly before: string; readonly after: string; readonly href?: string } | undefined;
  /** An approval (VAN-0014 point 11): a choice is the answer, and words alone decide nothing. */
  readonly kind?: 'approval';
  /** Its answer takes pictures: the card shows where to paste them. */
  readonly pictures?: true;
  readonly choices: readonly CardChoice[];
}

export function cardOf(q: Pick<Question, 'id' | 'text'> & Partial<Pick<Question, 'header' | 'why' | 'choices' | 'multi' | 'options' | 'before' | 'silent' | 'step' | 'start' | 'fields' | 'approval'>>): QuestionCard & Partial<Pick<AskCard, 'kind'>> {
  const choices: readonly CardChoice[] = (q.choices ?? (q.options ?? []).map((label) => ({ label, line: '' }))).map((c) => (q.approval && c.label === DECLINE ? { ...c, note: 'needed' as const } : c));
  return { id: q.id, header: q.header ?? 'Question', ...(q.why ? { why: q.why } : {}), text: q.text, choices, multi: q.multi === true, ...(q.approval ? { kind: 'approval' as const } : {}), ...(q.fields?.length ? { fields: q.fields } : {}), ...(q.step ? { step: true as const } : {}), ...(q.before ? { before: q.before } : {}), ...(q.silent ? { silent: q.silent } : {}), ...(q.start ? { start: { ...q.start, templates: [] } } : {}) };
}

/** Two or more lines of the question that read as a list: choices named in its words. */
const LISTED = /^\s*(?:[-*+]|\d{1,2}[.)]|[A-Ha-h][.)]|\([A-Ha-h1-9]\))\s+\S/;
export function namesChoices(q: string): boolean {
  return q.split('\n').filter((l) => LISTED.test(l)).length >= 2;
}

/** One line of 1 to `max` characters, or the refusal that names the field. */
function oneLine(what: string, v: string | undefined, rule: string, max = LINE_MAX): string {
  const t = v?.trim() ?? '';
  if (!t || t.includes('\n')) throw badRequest(`${rule}. ${ASK_SHAPE}`);
  if (t.length > max) throw badRequest(tooLong(what, t.length, ASK_SHAPE));
  return t;
}

/**
 * The ask's shape, checked (VAN-3142, VAN-3147): a header, a why-now line,
 * and choices with a pick and its reason, or words on purpose. A question
 * that lists choices in its words sends them.
 */
export function shapeOf(q: string, s: AskShape | undefined): QuestionShape {
  const header = s?.header?.trim();
  if (!header) throw badRequest(`a question has a header: the ask in a few words, such as "Retire the copy?". ${ASK_SHAPE}`);
  if (header.length > HEADER_MAX || header.includes('\n')) throw badRequest(header.length > HEADER_MAX ? tooLong('header', header.length, ASK_SHAPE) : ASK_SHAPE);
  const why = oneLine('why', s?.why, 'a question says why it is asked now, in one line (why): what the answer unblocks');
  const given = s?.choices ?? [];
  if (s?.fields !== undefined) {
    if (given.length || s.words || s.multi) throw badRequest(`fields go alone: no choices, words, or multi. Sending the values is the person's yes, and they may always answer in words instead. ${ASK_SHAPE}`);
    const parsed = QuestionFieldsSchema.safeParse(s.fields);
    if (!parsed.success) throw badRequest(`the fields are refused (${parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ')}). ${ASK_SHAPE}`);
    if (new Set(parsed.data.map((f) => f.name)).size !== parsed.data.length) throw badRequest('each field has a name of its own');
    const send = s.send === undefined ? FIELDS_SEND : oneLine('send', s.send, 'send is the button\'s words, one line');
    if (send.length > OPTION_MAX) throw badRequest(tooLong('send', send.length, ASK_SHAPE));
    return { header, why, fields: parsed.data, choices: [{ label: send, line: 'Sends these values. This is your yes: the agent writes them where they belong.' }] };
  }
  if (s?.send !== undefined) throw badRequest(`send goes with fields. ${ASK_SHAPE}`);
  if (!given.length) {
    if (namesChoices(q)) throw badRequest(`the question lists choices in its words but sends none; send each as a choice with a label and a line. ${ASK_SHAPE}`);
    if (s?.multi) throw badRequest(`multi goes with choices. ${ASK_SHAPE}`);
    if (!s?.words) throw badRequest(`a question sends its choices, with your pick and why, or says words: true when the answer is a fact only the person holds; a step the person does is sent with task, never ask. ${ASK_SHAPE}`);
    return { header, why, words: true };
  }
  if (s?.words) throw badRequest(`words: true goes with no choices; a question with choices takes words anyway. ${ASK_SHAPE}`);
  if (given.length < 2 || given.length > OPTIONS_MAX) throw badRequest(`a question offers 2 to ${OPTIONS_MAX} choices, or none. ${ASK_SHAPE}`);
  const choices = given.map((c): Choice => ({ label: c.label.trim(), line: c.line.trim(), ...(c.pick ? { pick: true as const, because: oneLine('because', c.because, `your pick says why you pick it, in one line (because), on ${c.label.trim()}`, CHOICE_LINE_MAX) } : {}) }));
  const long = choices.find((c) => c.label.length > OPTION_MAX);
  if (long) throw badRequest(tooLong('choice', long.label.length, ASK_SHAPE));
  const longLine = choices.find((c) => c.line.length > CHOICE_LINE_MAX);
  if (longLine) throw badRequest(tooLong('choice line', longLine.line.length, ASK_SHAPE));
  if (choices.some((c) => !c.label || c.label.includes('\n'))) throw badRequest(ASK_SHAPE);
  if (choices.some((c) => !c.line || c.line.includes('\n'))) throw badRequest(`every choice needs a line that says what it does and costs. ${ASK_SHAPE}`);
  if (new Set(choices.map((c) => c.label)).size !== choices.length) throw badRequest('the choices a question offers differ from each other');
  if (given.some((c) => !c.pick && c.because)) throw badRequest(`because goes on your pick only. ${ASK_SHAPE}`);
  const picks = choices.filter((c) => c.pick).length;
  if (!picks) throw badRequest(`a question marks the choice you would pick (pick: true) and says why (because); the person opens it cold. ${ASK_SHAPE}`);
  if (!s?.multi && picks > 1) throw badRequest(`a question with one answer marks one pick; send multi: true to let the person pick several. ${ASK_SHAPE}`);
  return { header, why, choices, ...(s?.multi ? { multi: true as const } : {}) };
}

/** What an agent does in place of a question that is none of the three (VAN-3186): the refusal says the fix. */
export const ASKS_RULE = 'An agent asks a person one of four things, named with asks (VAN-3186, ORC-2007): "ruling" when the work clashes with a decision record or an item, which the question names by its key; "choice" between two answers that are each the best, sent as choices; "yours" for a fact only the person holds, answered in words, or in fields when the fact is values you will write somewhere (their answer is the yes, and you write the values); "yes" for an act you can do and a rule keeps the choice of for your person, when no Orrery action does it (with one, ask for the action\'s run, and its approval goes to them): name the act, what it changes, and its undo, with two choices, and do it yourself on their yes. A step only the person can do with their own body or sign-in is never a question: send it with task, as steps, each with its needs. Work the item cannot go on without, which another job owes, is never a question either: send it with work, as a Start card (guide#start-cards). Anything else is yours to settle, so ask nothing: leave to start, to go on, or to take the next part (go on); where an item is filed, which epic it serves, who owns it, or whether agents take it (pick, write your pick as a note on the item, and go on; the person moves it if it is wrong); and an answer with one clear pick (build your pick and note why)';

/** An agent's question is one of the three (VAN-3186 point 3): it names which, a ruling names what it clashes with, and a choice sends its choices. */
export function onlyThree(q: string, shape: AskShape | undefined): Asks {
  const asks = shape?.asks;
  if (!asks || !ASKS.includes(asks)) throw badRequest(ASKS_RULE);
  if (shape?.fields !== undefined && asks !== 'yours') throw badRequest(`fields ask for a fact only the person holds: asks yours. ${ASKS_RULE}`);
  if (asks === 'ruling' && !keysIn(q, shape?.why ?? '').length) throw badRequest(`a ruling names the record or the item the work clashes with, by its key, in the question's words. ${ASKS_RULE}`);
  if (asks === 'choice' && !shape?.choices?.length) throw badRequest(`a choice sends the answers it is between, as choices. ${ASKS_RULE}`);
  if (asks === 'yes' && !shape?.choices?.length) throw badRequest(`a yes sends two choices, such as the act itself and leaving it, your pick marked. ${ASKS_RULE}`);
  return asks;
}

/** A Markdown link with its name, which a question may carry; any other web address in it is bare. */
const NAMED_LINK = /\[[^\]\n]+\]\(\s*<?https?:\/\/[^)\s]+>?(?:\s+"[^"]*")?\s*\)/g;

/**
 * A question's bare web addresses, each named by the page it reaches and its
 * site, so the person reads words and the agent is not sent back to name it
 * (VAN-0010): `https://dash.example.com/d/api-latency` becomes
 * `[api-latency on dash.example.com](https://dash.example.com/d/api-latency)`.
 */
export function namedLinks(q: string): string {
  const named: string[] = [];
  const held = q.replace(NAMED_LINK, (m) => `\u0000${named.push(m) - 1}\u0000`);
  const out = held.replace(/<?(https?:\/\/[^\s<>()\]]+[^\s<>()\].,;:!?'"])>?/g, (_m, url: string) => {
    let u: URL;
    try {
      u = new URL(url);
    } catch {
      return url;
    }
    const page = decodeURIComponent(u.pathname.split('/').filter(Boolean).pop() ?? '');
    const name = /[a-z]{3}/i.test(page) && page.length <= 60 ? `${page} on ${u.host}` : u.host;
    return `[${name}](${url})`;
  });
  return out.replace(/\u0000(\d+)\u0000/g, (_m, i: string) => named[Number(i)]!);
}

/** A question a person reads on the Desk is short and shaped, and names its links (VAN-0010); the refusal names the topic that says how. */
export function plainQuestion(q: string): void {
  if (q.length > QUESTION_MAX) throw badRequest(tooLong('question', q.length, `a question is at most ${QUESTION_MAX} characters: the ask in bold with its link, what it does, its risk, and what happens next, in short paragraphs; put the detail in a note or a file (guide#writing-for-a-person)`));
  if (/https?:\/\//.test(q.replace(NAMED_LINK, ''))) throw badRequest('a question names each link, as [the dashboard](https://...), never a bare address (guide#writing-for-a-person)');
}

/** A run in the catalog, by its page or its link target. */
const CATALOG_RUN = /\/actions\/runs\/[A-Za-z0-9_-]+|\brun:[a-z][a-z0-9-]*#[A-Za-z0-9_-]+/;

/** An approval or a run in the catalog is waited on, never asked about (ORC-1019): the person decides it once, where it is. */
export function refuseRunQuestion(q: string): void {
  if (CATALOG_RUN.test(q)) throw badRequest('a question may not ask a person to decide a run in the catalog: link the item waits-on run:<catalog>#<id> and let it go; the person decides the run in their Inbox, and the item goes on when it ends (guide#waiting-on-a-run)');
}

/** Whom a question on the item asks: its owner for a ruling, who holds the records it weighs, never the person who only asked for the work; a request's asker (VAN-3029); else its owner; else whoever asked for it; else the person the asker acts for, when one does. */
export function askedOf(def: KindDef, s: Pick<ItemState, 'askerId' | 'owner'>, asker?: string, asks?: Asks): Owner[] {
  if (asks === 'ruling' && s.owner) return [s.owner];
  if (rootOf(def) === 'request' && s.askerId) return [{ kind: 'user', id: s.askerId }];
  if (s.owner) return [s.owner];
  if (s.askerId) return [{ kind: 'user', id: s.askerId }];
  return asker ? [{ kind: 'user', id: asker }] : [];
}

/** Whether a question asks this person, by name or by a team of theirs. */
export const asks = (q: Pick<Question, 'to'>, who: { readonly userId: string; readonly teamIds: readonly string[] }): boolean => q.to.some((o) => (o.kind === 'user' ? o.id === who.userId : who.teamIds.includes(o.id)));

/** The open question that asks this person, newest first; any open one when none asks them by name. */
export function questionFor(s: Pick<ItemState, 'questions'>, who: { readonly userId: string; readonly teamIds: readonly string[] }): Question | undefined {
  const open = [...s.questions].reverse();
  // The yes a start waits on is asked only of whoever may give it (VAN-2045), and a request's approval of its approvers: anyone else reads that it waits.
  return open.find((q) => asks(q, who)) ?? open.find((q) => !q.gate && !q.approval);
}

const isLabels = (s: QuestionShape | readonly string[]): s is readonly string[] => Array.isArray(s);

/** The `asked` event a question makes, from the principal that asks: a question of the chat's shape, or the hub's own with bare labels. */
export function askedEvent(p: Pick<Principal, 'userId' | 'agent' | 'run'> | null, text: string, to: readonly Owner[], shape: QuestionShape | readonly string[] | undefined): Extract<EventData, { type: 'asked' }> {
  const asked = shape === undefined ? {} : isLabels(shape) ? { options: shape } : shape;
  return { type: 'asked', id: randomId(), text, ...asked, to, by: p?.userId ?? null, ...(p?.agent ? { agent: p.agent.id } : {}), ...(p?.run ? { run: p.run } : {}) };
}

/**
 * A question names each item and record by its title, and links each
 * place in Vantage it sends its person to (VAN-0005): the
 * person opens it cold, and a key alone tells them nothing. Its words link
 * each key as `[KEY (Title)](url)`; its why and its choices, drawn as
 * plain text, read `KEY (Title)`. Only what the asker may open resolves.
 */
export async function titled(ctx: AppContext, p: Principal, text: string, shape: QuestionShape): Promise<{ readonly text: string; readonly shape: QuestionShape }> {
  const choices = shape.choices ?? [];
  const links = await linksFor(ctx, p, keysIn(text, shape.why ?? '', ...choices.flatMap((c) => [c.label, c.line])));
  return {
    text: linkPlaces(linkKeys(text, links), ctx.config.PUBLIC_URL),
    shape: { ...shape, ...(shape.why ? { why: titleKeys(shape.why, links) } : {}), ...(shape.choices ? { choices: shape.choices.map((c) => ({ ...c, label: titleKeys(c.label, links), line: titleKeys(c.line, links) })) } : {}) },
  };
}

/**
 * Asks a person on the item (VAN-3137): any kind, in any state, in the
 * chat's question shape (VAN-3142, VAN-3147). It moves nothing. The item
 * reads as waiting on the person it asks until they answer. With reword,
 * the side that asked puts an open question in new words and shape; whom
 * it asks, who asked, and the run that waits on it stay.
 */
export async function ask(ctx: AppContext, p: Principal, ref: string, question: string, key: string | undefined, shape?: AskShape): Promise<WriteAnswer> {
  requirePerson(p, 'asking on an item');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const q = namedLinks(question.trim());
  if (!q) throw badRequest('a question has words');
  if (shape?.explain) return explainOwn(ctx, p, ref, q, key, typeof shape.explain === 'string' ? shape.explain : undefined);
  const f = await findItem(ctx, p, ref);
  let checked: Awaited<ReturnType<typeof titled>>;
  try {
    plainQuestion(q);
    if (isAgent(p)) refuseSentNowhere(q);
    refuseRunQuestion(q);
    // A person asks what they like; an agent asks one of three things, and the shape it keeps says which. A Start card asks for a step only the person can do: start work.
    if (shape?.work && (shape.choices || shape.words || shape.multi || shape.header)) throw badRequest(`a Start card's header and choices are the hub's: send ask, why, and work. ${START_SHAPE}`);
    const shaped = shape?.work ? startShapeOf(f.item.key, shape.why, await keepStart(ctx, p, f.item.key, shape.work)) : isPlain(p, shape) ? { words: true as const } : shapeOf(q, shape);
    const asks = shape?.work ? undefined : isAgent(p) ? onlyThree(q, shape) : undefined;
    if (asks === 'ruling') await requireWholeGround(ctx, p, [q, shape?.why ?? '', ...(shape?.choices ?? []).flatMap((c) => [c.label, c.line])]);
    checked = await titled(ctx, p, q, { ...shaped, ...(asks ? { asks } : {}) });
  } catch (err) {
    // An ask the hub refuses as written is a miss against its writer (VAN-0014 point 9), and the refusal goes back as it was.
    if (err instanceof HttpError && err.status === 400) await recordMiss(ctx.db, ctx.log, { orgId: p.orgId, miss: 'refused-ask', writer: await writerOf(ctx.db, p.orgId, { agent: p.agent?.id ?? null, by: p.userId, run: p.run ?? null }), itemId: f.item.id });
    throw err;
  }
  const { text: named, shape: asked } = checked;
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  // Whoever may work the item may ask on it; the triage agent asks on what waits on it (VAN-3134).
  if (!f.caller.job) requireWorker(f, members);
  if (f.item.class === 'done') throw new HttpError(409, `${f.item.key} is done; ask on the work that goes on, or reopen it first`);
  const a = await commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    if (shape?.reword !== undefined) {
      const reword = shape.reword;
      const old = reword === true ? [...s.questions].reverse().find((x) => askingSide(x, s, p)) : s.questions.find((x) => x.id === reword);
      if (!old) throw new HttpError(409, reword === true ? `${s.key} has no open question your side asked` : `${s.key} has no open question ${reword}`);
      if (!askingSide(old, s, p)) throw forbidden(`${s.key}'s question was asked by someone else; only the side that asked rewords it, or the item's owner one the hub asked`);
      const data: EventData = { type: 'reworded', asked: old.id, text: named, ...asked };
      return { events: [{ id: s.id, data }], line: `${s.key} reworded its question; it still asks the same people and waits on their answer`, key: s.key, named: (x) => namedBy(def, x, members) };
    }
    const to = askedOf(def, s, p.userId, asked.asks);
    const data = askedEvent(p, named, to, asked);
    return { events: [{ id: s.id, data }], line: `${s.key} asks a person${asked.choices ? `: ${asked.choices.map((c) => c.label).join(', ')}` : ''}; it stays in ${s.state} and waits on their answer`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
  // A person reads the question, so an agent hears the hub's inside words it used (VAN-3187 point 3).
  return isAgent(p) && a.status === 'done' ? { ...a, line: `${a.line}${await asksHard(ctx, p, [q, shape?.header, shape?.why, ...(shape?.choices ?? []).flatMap((c) => [c.label, c.line])])}` } : a;
}

/** The hub asks the people named on the item, in its own write and its own shape (VAN-0014 point 4); the state before when it names nobody. */
export async function hubAsksOf(tx: Db, orgId: string, before: ItemState, to: readonly Owner[], q: HubQuestion, named: (s: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  return asksAs(tx, orgId, before, to, q.text, named, q.shape, null);
}

/** One `asked` event the hub writes, as the asker named or as no person. */
async function asksAs(tx: Db, orgId: string, before: ItemState, to: readonly Owner[], text: string, named: (s: ItemState) => ReturnType<typeof namedBy>, shape: readonly string[] | QuestionShape | undefined, asker: Pick<Principal, 'userId' | 'agent' | 'run'> | null): Promise<ItemState> {
  if (!to.length) return before;
  return append(tx, { orgId, itemId: before.id, before, data: askedEvent(asker, text.slice(0, QUESTION_MAX), to, shape), actor: HUB, key: undefined, answer: `${before.key}: asked its person`, named });
}


/** Whether a person may answer an item's question: one it asks, the item's owner, or one who writes its space; an approver's yes, only one it asks. */
export function mayAnswer(f: { readonly item: Pick<ItemState, 'owner'>; readonly caller: { readonly role?: string | undefined } }, q: Pick<Question, 'to' | 'approval'>, p: { readonly userId: string; readonly teamIds: readonly string[] }): boolean {
  if (q.approval) return asks(q, p);
  const o = f.item.owner;
  const owns = o ? (o.kind === 'user' ? o.id === p.userId : p.teamIds.includes(o.id)) : false;
  return asks(q, p) || owns || f.caller.role === 'author';
}
/**
 * A person answers a question open on the item: with a choice it offers
 * (several, when it lets them), with words, with pictures, or with any of them
 * together. It clears the question and moves nothing; the item's holder hears what was picked and
 * said, and a run that waits on it goes on.
 */
export async function answerQuestion(ctx: AppContext, p: Principal, ref: string, input: { readonly option?: string | undefined; readonly options?: readonly string[] | undefined; readonly text?: string | undefined; readonly question?: string | undefined; readonly values?: Readonly<Record<string, string>> | undefined; readonly pictures?: readonly CommentPicture[] | undefined }, key: string | undefined): Promise<WriteAnswer> {
  if (isAgent(p) || p.module) throw forbidden('a person answers a question; an agent asks one');
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const words = input.text?.trim() || undefined;
  const sentValues = input.values && Object.keys(input.values).length ? input.values : undefined;
  const picked = [...new Set(input.options ?? (input.option !== undefined ? [input.option] : []))];
  if (!picked.length && !words && !sentValues && !input.pictures?.length) throw badRequest('an answer picks a choice offered (option; options when it lets you pick several), says words (text), or shows pictures (pictures), alone or together');
  if (words && words.length > NOTE_MAX) throw badRequest(tooLong('answer', words.length, `an answer is at most ${NOTE_MAX} characters; attach a longer text as a file`));
  const f = await findReadable(ctx, p, ref);
  requireNotManaged(f);
  requireNotStake(f, f.item.questions.some((q) => asks(q, p)));
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  // The answer that starts a request's action again starts it first: one Orrery refuses leaves the question open.
  if (picked.includes(START_AGAIN)) await startedByAnswer(ctx, p, f, members, input.question);
  const back: { chat?: AskingChat | undefined; starts?: boolean } = {};
  const done = await withPictures(ctx, p, f.item.id, input.pictures, (kept) => commit({ ctx, p, key, ...(f.publicly ? { plain: true as const } : {}) }, f.item.id, async (tx, before) => {
    const s = before!;
    const q = input.question ? s.questions.find((x) => x.id === input.question) : questionFor(s, p);
    // A question asked of someone else is not one a public reader is shown.
    if (!q || (f.publicly && !asks(q, p))) throw new HttpError(409, input.question ? `${s.key} has no open question ${input.question}` : `${s.key} has no open question; write a note instead`, { say: 'This was answered or taken back already, so your answer was not sent.', moved: true });
    // The yes a start waits on is only for whoever may start builders in the space (VAN-2045), and starts each item it covers with the answer.
    // An approver's answer is theirs alone, and a decline declines the request with it (VAN-3155 point 8).
    const acts: { readonly marks?: Partial<AnsweredData>; readonly events: readonly Pending[]; readonly line: string } | undefined = q.gate ? await gateAnswered(tx, p, s, q, picked[0]) : q.approval ? approvalAnswered(def, s, q, p, picked[0], words) : undefined;
    if (!acts && !mayAnswer({ item: s, caller: f.caller }, q, p)) throw forbidden(`${s.key}'s question asks someone else; its owner, the people it asks, and the people who write its space answer it`);
    // Every step offers Not needed (VAN-3188 point 6), one asked before it did too.
    const labels = [...new Set([...cardOf(q).choices.map((c) => c.label), ...(q.step ? [STEP_NOT_NEEDED] : [])])];
    // Values sent are the yes of a question that asks for them: its one send choice, picked or not.
    const send = q.fields?.length ? q.choices?.[0]?.label : undefined;
    if (sentValues && !send) throw badRequest(`${s.key}'s question asks for no values; answer it with a choice or in words`);
    const chose = sentValues && send && !picked.length ? [send] : picked;
    if (chose.some((o) => !labels.includes(o))) throw badRequest(`${s.key}'s question offers ${labels.length ? labels.join(', ') : 'no choices to pick; answer it in words'}`);
    await mayTryAgain(tx, p, s, q, chose[0]);
    if (chose.length > 1 && !q.multi) throw badRequest(`${s.key}'s question takes one choice`);
    let values: Record<string, string> | undefined;
    if (send && chose[0] === send) {
      const got = fieldValues(q.fields ?? [], sentValues ?? {});
      if ('faults' in got) throw badRequest(`${s.key}'s question needs its values: ${got.faults.join('; ')}. Or answer in words why you cannot give them`);
      values = got.values;
    }
    const chosen = chose.length ? (q.multi ? { picks: chose } : { answer: chose[0]! }) : {};
    // A press says the act is done, never that it worked (VAN-3188): the side that asked hears what to run now. A secret is seen as it is stored.
    const verify = q.step && chose[0] === STEP_DONE && q.needs !== 'secret' ? { verify: q.verify ?? VERIFY_ANYWAY } : {};
    // A Sprout conversation that asked goes on with the answer as its next message, in this same write (VAN-3146).
    const chat = (back.chat = acts ? undefined : await chatThatAsked(tx, s, q));
    const data: AnsweredData = { type: 'answered', asked: q.id, ...chosen, ...(words ? { text: words } : {}), ...(kept.length ? { files: kept.map((k) => ({ id: k.fileId, name: k.name })) } : {}), ...verify, ...acts?.marks, ...(values && Object.keys(values).length ? { values } : {}), ...(chat ? answeredIn(chat) : !acts && (await answerStarts(tx, f, s, q, p)) ? { go: p.userId } : {}) };
    if (chat) await sendAnswer(tx, s, q, chat, data);
    back.starts = data.go !== undefined;
    // The hub's own question of who owns the item acts on its answer: the person picked owns it (VAN-0014 point 4).
    if (acts) return { events: [...(await landPictures(tx, s.id, kept)).map((d) => ({ id: s.id, data: d })), { id: s.id, data }, ...acts.events], line: `${s.key} answered: ${chose[0] ?? 'in words'}; ${acts.line}`, key: s.key, named: (x) => namedBy(def, x, members) };
    const owner = !s.owner && q.by === null && chose.length === 1 ? q.choices?.find((c) => c.label === chose[0])?.owner : undefined;
    const events: EventData[] = [...(await landPictures(tx, s.id, kept)), data, ...(owner ? [{ type: 'assigned' as const, owner }] : [])];
    return { events: events.map((d) => ({ id: s.id, data: d })), line: `${s.key} answered${chose.length ? `: ${chose.join(', ')}` : ''}${owner ? ', who owns it now' : ''}${kept.length ? ` with ${kept.length === 1 ? 'a picture' : `${kept.length} pictures`}` : ''}; it stays in ${s.state}`, key: s.key, named: (x) => namedBy(def, x, members) };
  }));
  if (back.chat && !back.chat.left) await turnChat(ctx, back.chat.id);
  // With no session left to wake, the answer starts an agent now, not on the next pass.
  if (back.starts) await answerPass(ctx, p.orgId, f.item.id);
  return done;
}

/**
 * The side that asked withdraws an open question it no longer needs
 * (VAN-3137): the fact that settles it landed, or it was asked in error.
 * It answers nothing and picks no option; it clears the question, says
 * why, and tells the people it asked and the item's holder. Any state.
 * It names one by its id or its title, else takes the newest; a name that
 * matches nothing is refused with the list to pick from.
 */
export async function withdrawQuestion(ctx: AppContext, p: Principal, ref: string, input: { readonly note: string; readonly question?: string | undefined; readonly done?: boolean | undefined; }, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const note = input.note.trim();
  if (!note) throw badRequest('a withdrawal says why in a note: the fact that settled the question, or that it was asked in error');
  if (note.length > NOTE_MAX) throw badRequest(tooLong('note', note.length, `a withdrawal's note is at most ${NOTE_MAX} characters`));
  const f = await findItem(ctx, p, ref);
  requireNotManaged(f);
  const def = f.kind.definition;
  const members = await membersOf(ctx.db, p.orgId, def);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const mine = [...s.questions].reverse().filter((q) => askingSide(q, s, p));
    const want = input.question?.trim();
    // A step is named by its title, since the side that asked never saw its id; so is a question, by its first line.
    const titled = want ? mine.filter((x) => headOf(x.text).toLowerCase() === want.toLowerCase()) : [];
    const open = mine.length ? ` Your side's open ones, each by id and title: ${mine.map((x) => `${x.id} "${headOf(x.text)}"`).join('; ')}` : '';
    if (titled.length > 1) throw new HttpError(409, `${s.key} has ${titled.length} open questions titled "${want}"; name one by its id.${open}`);
    const q = want ? (s.questions.find((x) => x.id === want) ?? titled[0]) : mine[0];
    if (!q) throw new HttpError(409, want ? `${s.key} has no open question "${want}".${open}` : `${s.key} has no open question your side asked`);
    if (q.gate || q.approval) throw new HttpError(409, q.gate ? `${s.key} asks for the yes its start waits on; stop the start to take the question back` : `${s.key} asks its approver, as its type says; the question goes when they answer, or when the request no longer needs them`);
    if (!askingSide(q, s, p)) throw forbidden(`${s.key}'s question was asked by someone else; only the side that asked withdraws it, and only the person it asks answers it`);
    if (input.done) {
      // The side that asked tried what the step was for, and it works (VAN-3188): the step is found done, in the words of what it saw.
      if (!q.step) throw badRequest('done ends a step your own try proved done; a question is answered by the person it asks, or withdrawn with why');
      if (note.length > STEP_LINE_MAX || note.includes('\n')) throw badRequest(`what you saw is one line of at most ${STEP_LINE_MAX} characters, as a sentence the step's person reads: "The report signed in with the new token."`);
      const found: EventData = { type: 'answered', asked: q.id, answer: STEP_FOUND, text: note, via: 'agent', when: q.heard ? 'event' : 'asked' };
      return { events: [{ id: s.id, data: found }], line: `${s.key}: its step "${headOf(q.text)}" is found done, as you saw it; it stays in ${s.state}`, key: s.key, named: (x) => namedBy(def, x, members) };
    }
    const data: EventData = { type: 'withdrawn', asked: q.id, note };
    return { events: [{ id: s.id, data }], line: `${s.key} withdrew its ${q.step ? `step "${headOf(q.text)}"` : 'question'}; it stays in ${s.state}`, key: s.key, named: (x) => namedBy(def, x, members) };
  });
}

/** A question that parked an item in a state, before a question was a fact (VAN-3137): the state it was asked in, its words and answers, and who asked. */
export interface Parked {
  readonly from: string;
  readonly note: string;
  readonly options?: readonly string[] | undefined;
  readonly by: Pick<Principal, 'userId' | 'agent'> | null;
}

/** The question that parked the item in this state: its newest move, when that move led here and asked. */
export async function parkedIn(tx: Db, itemId: string, state: string): Promise<Parked | undefined> {
  const e = (await tx.query<{ data: EventData; actor_id: string | null; agent_id: string | null }>("select data, actor_id, agent_id from item_events where item_id = $1 and type = 'moved' order by position desc limit 1", [itemId]))[0];
  const d = e?.data;
  if (!d || d.type !== 'moved' || !d.question || d.to !== state || !d.note) return undefined;
  return { from: d.from, note: d.note, options: d.options, by: e.actor_id ? { userId: e.actor_id, ...(e.agent_id ? { agent: { id: e.agent_id, label: '' } } : {}) } : null };
}

/** Asks a parked question again on the item in its new state, as the person and agent who asked it. Answers the state after. */
export function carryQuestion(tx: Db, orgId: string, after: ItemState, parked: Parked, def: KindDef, named: (s: ItemState) => ReturnType<typeof namedBy>): Promise<ItemState> {
  return asksAs(tx, orgId, after, askedOf(def, after, parked.by?.userId), parked.note, named, parked.options, parked.by);
}
