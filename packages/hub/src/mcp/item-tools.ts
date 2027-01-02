/**
 * vantage_item: the actions on tracked items, many in one call. Each
 * action commits alone through the tracking verbs every door calls, with a
 * key the door makes when the caller brings none, and answers one line.
 * What an agent's action says to a person is read before it runs
 * (item-door.ts).
 */
import type { QuestionField } from '@vantage/mcp';
import type { Asks } from '../tracking/question-shape.ts';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { snooze, unsnooze } from '../desk/snooze.ts';
import { ITEM, LEASE, QUEUE, WORK_IMPORT, importText } from '@vantage/mcp';
import { leaseAct, type LeaseAct } from '../leases/verb.ts';
import { runImport } from '../tracking/import-verb.ts';
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { randomId } from '../crypto.ts';
import { badRequest, HttpError } from '../http.ts';
import { namedFile } from '../uploads.ts';
import { attach, hold, link, move, note, put, release, repeat, watch, type WriteAnswer } from '../tracking/write.ts';
import { abort } from '../tracking/abort.ts';
import { join } from '../tracking/asker-join.ts';
import { startItem } from '../tracking/start.ts';
import { putOff, type DayPick } from '../tracking/plan-day.ts';
import { workOutAgain } from '../tracking/plan-graph.ts';
import { attachmentType } from '../sprout/contract.ts';
import { showcase } from '../tracking/showcase.ts';
import { relocate } from '../tracking/relocate.ts';
import { delegateTo } from '../sprout/item-start.ts';
import type { ShotInput } from '../tracking/showcase-shape.ts';
import { claim, finish, renew } from '../tracking/work.ts';
import { ask, withdrawQuestion } from '../tracking/questions.ts';
import { fileStep, type StepInput } from '../tracking/step-ask.ts';
import { undoRun } from '../tracking/undo.ts';
import { nameStanding } from '../tracking/standing-run.ts';
import { measure } from '../tracking/measure.ts';
import { keepCheckpoint } from '../tracking/checkpoint.ts';
import { discard, restore } from '../tracking/discard.ts';
import { detach, type DetachInput } from '../tracking/detach.ts';
import { holds } from '../tracking/recheck.ts';
import { tick, type TickInput } from '../tracking/tick.ts';
import { reshape, type Piece } from '../tracking/reshape.ts';
import { markStarter, stamp, type StampInput } from '../tracking/stamp.ts';
import type { Audience } from '../tracking/audience.ts';
import { editNote, retractNote } from '../tracking/note-fix.ts';
import { reopenNote, settleNote } from '../tracking/note-thread.ts';
import { suggest, type SuggestInput } from '../tracking/suggest.ts';
import { align, type AlignInput } from '../tracking/align.ts';
import type { HandOutInput } from '../tracking/handout.ts';
import { commandText, runCommand } from '../tracking/command.ts';
import type { Place } from '../tracking/rank.ts';
import { queue, queueText } from '../tracking/queue.ts';
import { readAtDoor } from '../desk/card-pass.ts';
import { keepFirst } from '../writing/words-door.ts';
import { noteIsForPerson, throughDoor, type Through } from './item-door.ts';
import { guardFor, refusalText, text } from './run.ts';
import { keysIn, parseDecisionRef } from '@vantage/model';
import { registryByPrefix } from '../decisions/repo.ts';
import { ruleDecision } from '../decisions/rule.ts';
import { rulingOf, suggestRuling } from '../decisions/suggest.ts';
import { recordUrl } from '../decisions/read.ts';
import { linkKeys, linksFor, noteOf } from '../text/links.ts';
import { commentLink, postComment, recordMentionScope } from '../mentions.ts';

export interface Action {
  readonly item?: string | undefined;
  readonly command?: string | undefined;
  readonly move?: string | undefined;
  readonly kind?: string | undefined;
  readonly title?: string | undefined;
  readonly labels?: Record<string, string> | undefined;
  readonly owner?: string | undefined;
  readonly note?: string | undefined;
  /** With a note alone: a person its words are for, or the next worker. */
  readonly reader?: 'person' | 'agent' | undefined;
  readonly from?: string | undefined;
  readonly to?: string | undefined;
  readonly audience?: Audience | undefined;
  readonly draft?: true | undefined;
  readonly answer_from?: { page: string; quote: string }[] | undefined;
  readonly files?: string[] | undefined;
  readonly private?: boolean | undefined;
  readonly measure?: number | undefined;
  readonly checkpoint?: { id: string; round?: string | undefined; fields: Record<string, string> } | undefined;
  readonly revision?: string | undefined;
  readonly on?: string | undefined;
  readonly hold?: string | undefined;
  readonly release?: string | undefined;
  /** Abort the agent run that holds the item, with why (VAN-3064). */
  readonly abort?: string | undefined;
  readonly link?: { rel: string; target: string } | undefined;
  readonly unlink?: { rel: string; target: string } | undefined;
  readonly place?: Place | undefined;
  /** The plan to put the item in, by key or name, or none to take it out (VAN-3211); place says where in it. */
  readonly plan?: string | undefined;
  readonly attach?: { name: string; data: string; contentType?: string | undefined; caption?: string | undefined; shot?: ShotInput | undefined } | undefined;
  readonly showcase?: false | { file?: string | undefined; sentence?: string | undefined; none?: string | undefined; ask?: string | undefined; unask?: boolean | undefined } | undefined;
  readonly claim?: boolean | number | undefined;
  readonly estimate?: number | undefined;
  readonly began?: string | undefined;
  readonly renew?: boolean | undefined;
  readonly handout?: HandOutInput | undefined;
  readonly finish?: { move?: string | undefined; summary: string; proof?: string[] | undefined; handoff?: string | undefined; seconds?: number | undefined; ended?: string | undefined; cost?: { amount: number; currency: string; tokens?: number | undefined } | undefined } | undefined;
  readonly ask?: string | undefined;
  readonly header?: string | undefined;
  readonly why?: string | undefined;
  readonly stuck?: string | undefined;
  readonly detail?: string | undefined;
  readonly choices?: { readonly label: string; readonly line: string; readonly pick?: boolean | undefined; readonly because?: string | undefined }[] | undefined;
  readonly multi?: boolean | undefined;
  readonly words?: boolean | undefined;
  readonly fields?: readonly QuestionField[] | undefined;
  readonly send?: string | undefined;
  readonly asks?: Asks | undefined;
  readonly reword?: string | true | undefined;
  readonly explain?: boolean | string | undefined;
  readonly withdraw?: { readonly note: string; readonly question?: string | undefined; readonly done?: boolean | undefined } | undefined;
  readonly task?: StepInput | undefined;
  readonly work?: { readonly title: string; readonly done: readonly string[]; readonly template?: string | undefined } | undefined;
  readonly delegate?: boolean | string | undefined;
  readonly start?: true | 'anyway' | DayPick | undefined;
  readonly workout?: true | undefined;
  readonly area?: string | false | undefined;
  readonly as?: string | undefined;
  readonly watch?: boolean | undefined;
  /** Ask for a request too, or the email of the person who does (VAN-3155). */
  readonly join?: true | string | undefined;
  readonly snooze?: string | false | undefined;
  readonly undo?: { run: string; positions?: number[] | undefined; preview?: boolean | undefined } | undefined;
  readonly stand?: { scope: string } | undefined;
  readonly accept?: true | string[] | undefined;
  readonly discard?: { note: string; to?: string | undefined; dryRun?: boolean | undefined } | undefined;
  readonly restore?: { note?: string | undefined } | undefined;
  readonly detach?: DetachInput | undefined;
  readonly holds?: { note?: string | undefined; change?: string | undefined; version?: string | undefined } | undefined;
  readonly tick?: TickInput | undefined;
  readonly promote?: { criterion: number | string; kind?: string | undefined } | undefined;
  readonly demote?: { note?: string | undefined } | undefined;
  readonly split?: { into: Piece[]; note?: string | undefined } | undefined;
  readonly merge?: { into: string; note?: string | undefined } | undefined;
  readonly stamp?: StampInput | undefined;
  readonly starter?: boolean | undefined;
  readonly note_edit?: { id: number; text?: string | undefined; audience?: Audience | undefined } | undefined;
  readonly note_retract?: { id: number; reason?: string | undefined } | undefined;
  readonly note_settle?: { id: number; outcome: string } | undefined;
  readonly note_reopen?: { id: number } | undefined;
  readonly send_to?: readonly string[] | undefined;
  readonly reply_to?: number | undefined;
  readonly replaces?: number | undefined;
  readonly suggest?: SuggestInput | undefined;
  readonly align?: AlignInput | undefined;
  readonly key?: string | undefined;
}

/**
 * What vantage_item does with a decision record as its item (VAN-3069,
 * VAN-3022, VAN-3158): accept or decline what waits on it, suggest a
 * ruling for its rulers, or a note alone, which lands as a comment on it.
 * Any other act is an item's and is refused with what a record takes;
 * undefined when the item is no record.
 */
async function onRecord(ctx: AppContext, p: Principal, item: string, verb: string | undefined, a: Action): Promise<WriteAnswer | undefined> {
  const ref = parseDecisionRef(item);
  if (ref?.kind !== 'qualified' || !(await registryByPrefix(ctx.db, p.orgId, ref.prefix))) return undefined;
  const decline = verb === 'move' && a.move === 'declined';
  if (verb === undefined && a.note !== undefined && a.from === undefined && a.to === undefined && a.audience === undefined && a.draft === undefined && a.send_to === undefined && a.files === undefined) {
    const scope = await recordMentionScope(ctx, p, item, 'viewer');
    const { comment } = await postComment(ctx, { orgId: p.orgId, userId: p.userId, who: p.token ? `${p.userId} via token ${p.token.id}` : p.userId, surface: 'mcp', agent: p.agent?.id }, scope, { text: a.note });
    return { status: 'done', line: `${scope.record.ref} has your note as comment ${comment.id} ${commentLink(ctx.config.PUBLIC_URL, scope, comment)}`, key: '' };
  }
  if (verb === 'suggest') {
    const g = a.suggest!;
    const other = Object.keys(g.values ?? {}).filter((k) => k !== 'note');
    if (other.length || g.duplicate !== undefined || g.unsure !== undefined || g.set !== undefined) throw badRequest(`a suggested ruling of ${item} is move (accept or declined) and values.note, the analysis and the pick; it takes no ${[...other, ...(g.duplicate !== undefined ? ['duplicate'] : []), ...(g.unsure !== undefined ? ['unsure'] : []), ...(g.set !== undefined ? ['set'] : [])].join(', ')}`);
    return { status: 'done', line: await suggestRuling(ctx, p, item, { ruling: rulingOf(g.move), note: g.values?.['note'] ?? '' }), key: '' };
  }
  if (verb !== 'accept' && !decline) throw badRequest(`${item} is a decision record, not an item: vantage_item takes accept: true, move declined with a note, suggest (accept or declined, with values.note) for its rulers, or a note alone, which lands as a comment on it; change its text with vantage_patch`);
  if (verb === 'accept' && a.accept !== true) throw badRequest(`${item} is a decision record: accept: true accepts what waits on it whole`);
  if (decline && !a.note) throw badRequest(`a decline of ${item} says why: note`);
  const d = await ruleDecision(ctx, p, item, decline ? { decline: a.note! } : { accept: true, ...(a.note ? { note: a.note } : {}) });
  return { status: 'done', line: `${d.ref} ${decline ? 'declined what waited on it' : 'accepted'}; it is ${d.status}${d.revision ? ', and a revision still waits' : ''} ${ctx.config.PUBLIC_URL}${recordUrl(d.workspace, d.ref)}`, key: '' };
}

/**
 * An attached file's type, read from its name when none is given. A page stays
 * HTML, so it can be an item's showcase; every other name reads as a chat
 * attachment's does.
 */
function itemFileType(name: string, given: string): string {
  const type = attachmentType(name, given);
  return type === 'text/plain' && /\.html?$/i.test(name) ? 'text/html' : type;
}

/** Runs one action: exactly one of move, task, hold, release, watch, join, snooze, place, delegate, start, workout, measure, checkpoint, discard, restore, holds, tick, promote, demote, split, merge, stamp, starter, note_edit, note_retract, note_settle, note_reopen, suggest, align, link, unlink, attach, detach, or a note alone. */
async function act(ctx: AppContext, p: Principal, a: Action & { readonly key: string }): Promise<WriteAnswer> {
  const { key } = a;
  if (a.command !== undefined) {
    if (a.item !== undefined || Object.entries(a).some(([k, v]) => v !== undefined && k !== 'command' && k !== 'key')) throw badRequest('a command stands alone: its query names the items and its change what to do');
    const r = await runCommand(ctx, p, a.command, key);
    return { status: r.changed ? 'done' : 'unchanged', line: commandText(r), key: '' };
  }
  if (a.undo !== undefined) {
    if (Object.entries(a).some(([k, v]) => v !== undefined && k !== 'undo' && k !== 'key')) throw badRequest('an undo stands alone: it names its run, and the changes it takes back by position');
    return undoRun(ctx, p, a.undo.run, { positions: a.undo.positions, preview: a.undo.preview }, key);
  }
  if (a.stand !== undefined) {
    if (Object.entries(a).some(([k, v]) => v !== undefined && k !== 'stand' && k !== 'key')) throw badRequest('a stand stands alone: it names the program this conversation stands for');
    return { status: 'done', line: await nameStanding(ctx.db, p, a.stand.scope), key: '' };
  }
  if (!a.item) throw badRequest('an action names its item, or is a command, an undo, or a stand');
  const item = a.item;
  if (a.plan !== undefined) {
    if (Object.entries(a).some(([k, v]) => v !== undefined && !['item', 'plan', 'place', 'key'].includes(k))) throw badRequest('a plan goes in its own action, with place when it says where: {"item": "SW-12", "plan": "SW-40", "place": "first"}');
    return put(ctx, p, { item, plan: a.plan.trim().toLowerCase() === 'none' ? null : a.plan, place: a.place }, key);
  }
  const verbs = (['move', 'kind', 'hold', 'release', 'abort', 'place', 'link', 'unlink', 'attach', 'detach', 'claim', 'renew', 'finish', 'ask', 'withdraw', 'task', 'delegate', 'start', 'workout', 'area', 'watch', 'join', 'snooze', 'accept', 'measure', 'checkpoint', 'discard', 'restore', 'holds', 'tick', 'showcase', 'promote', 'demote', 'split', 'merge', 'stamp', 'starter', 'note_edit', 'note_retract', 'note_settle', 'note_reopen', 'suggest', 'align'] as const).filter((v) => a[v] !== undefined && (a[v] !== false || v === 'delegate' || v === 'area' || v === 'watch' || v === 'snooze' || v === 'starter' || v === 'showcase'));
  // A title, labels, and an owner are one change to the item's fields, made as put makes it.
  const fields = changesFields(a);
  if (fields && verbs.length) throw badRequest(`a change to title, labels, owner, or private goes in its own action, apart from ${verbs[0]}`);
  const none = (v: string | undefined): string | null | undefined => (v === 'none' ? null : v);
  const cleared = (l: Readonly<Record<string, string>> | undefined) => l && Object.fromEntries(Object.entries(l).map(([k, v]) => [k, none(v)]));
  if (fields) {
    // A note beside the change says why: the change lands, then the note.
    const r = await put(ctx, p, { item, title: a.title, labels: cleared(a.labels), owner: none(a.owner), private: a.private }, key);
    if (a.note === undefined) return r;
    const n = await note(ctx, p, item, a.note, noteKey(key), { from: a.from, to: a.to, audience: a.audience, files: a.files, reader: 'person' });
    return { ...r, line: `${r.line}; ${n.line}` };
  }
  if (verbs.length > 1) throw badRequest(`one action does one thing; ${verbs.join(' and ')} go in separate actions`);
  if (a.revision !== undefined && !a.move) throw badRequest('revision goes with a move; to set it alone, the owner puts the item');
  if (a.on !== undefined && !a.move) throw badRequest('on goes with a report-done move: the day the work was done');
  if ((a.note_edit || a.note_retract || a.note_settle || a.note_reopen) && a.note !== undefined) throw badRequest('note_edit, note_retract, and note_settle carry their own words: `text`, `reason`, or `outcome`; leave out note');
  if ((a.reply_to !== undefined || a.replaces !== undefined) && (verbs.length || a.note === undefined)) throw badRequest('reply_to and replaces go with a note alone: the id of the note or question it answers, or of the note whose place it takes');
  if (a.from !== undefined && (verbs.length || a.note === undefined)) throw badRequest('from goes with a note alone: the link to where the note came from');
  if (a.reader !== undefined && (verbs.length || a.note === undefined)) throw badRequest('reader goes with a note alone: person or agent');
  if (a.to !== undefined && (verbs.length || a.note === undefined)) throw badRequest('to goes with a note alone: run, for the run that works the item now, or a run by its id');
  if (a.files !== undefined && (verbs.length || a.note === undefined)) throw badRequest('files goes with a note alone: the ids of the item\'s files the note speaks of');
  if (a.send_to !== undefined && (verbs.length || a.note === undefined)) throw badRequest('send_to goes with a note alone: the people outside the request it is sent to by mail');
  if (a.answer_from !== undefined && (verbs.length || a.note === undefined)) throw badRequest('answer_from goes with a note alone: the help pages the answer rests on');
  if (a.draft !== undefined && (verbs.length || a.note === undefined)) throw badRequest('draft goes with a note alone: a reply that waits for a person to send it');
  if (a.audience !== undefined && ((verbs.length && verbs[0] !== 'move') || a.note === undefined)) throw badRequest('audience goes with a note, alone or on a move of a request: public or team');
  if (a.handout !== undefined && !a.claim) throw badRequest("handout goes with a claim: what the run was handed, sent with its first claim");
  if (a.estimate !== undefined && !a.claim) throw badRequest('estimate goes with a claim: the minutes of agent work you told your person this sitting would take, without its waits');
  if (a.began !== undefined && !a.claim) throw badRequest('began goes with a claim: when the work started, for work done before it had an item');
  const ruled = await onRecord(ctx, p, item, verbs[0], a);
  if (ruled) return ruled;
  switch (verbs[0]) {
    case 'move':
      return move(ctx, p, a.item, { to: a.move!, note: a.note, audience: a.audience, revision: a.revision, on: a.on, labels: cleared(a.labels), owner: none(a.owner) }, key);
    case 'hold':
      return hold(ctx, p, a.item, a.hold, key);
    case 'release':
      return release(ctx, p, a.item, a.release, key);
    case 'abort':
      return abort(ctx, p, a.item, a.abort!, key);
    case 'kind':
      return put(ctx, p, { item: a.item, kind: a.kind!, why: a.why }, key);
    case 'place':
      return put(ctx, p, { item: a.item, place: a.place! }, key);
    case 'delegate':
      return typeof a.delegate === 'string' ? delegateTo(ctx, p, a.item, a.delegate, key) : put(ctx, p, { item: a.item, delegate: a.delegate! }, key);
    case 'start':
      return typeof a.start === 'object' ? putOff(ctx, p, a.item, a.start, key) : startItem(ctx, p, a.item, a.start === 'anyway', key, a.note);
    case 'workout':
      return workOutAgain(ctx, p, a.item, key);
    case 'area':
      return relocate(ctx, p, a.item, a.area!, { why: a.why ?? a.note, as: a.as }, key);
    case 'watch':
      return watch(ctx, p, a.item, a.watch!, key);
    case 'join':
      return join(ctx, p, a.item, a.join!, key);
    case 'snooze':
      return a.snooze === false ? unsnooze(ctx, p, a.item) : snooze(ctx, p, a.item, a.snooze!);
    case 'accept':
      return move(ctx, p, a.item, { to: '', accept: a.accept!, note: a.note }, key);
    case 'link':
      return link(ctx, p, a.item, a.link!, key);
    case 'unlink':
      return link(ctx, p, a.item, { ...a.unlink!, remove: true }, key);
    case 'claim':
      return claim(ctx, p, a.item, typeof a.claim === 'number' ? a.claim : undefined, key, a.handout, a.estimate, a.began);
    case 'renew':
      return renew(ctx, p, a.item, key);
    case 'finish': {
      const f = a.finish!;
      const cost = f.cost ? { amount: f.cost.amount, currency: f.cost.currency, ...(f.cost.tokens !== undefined ? { tokens: f.cost.tokens } : {}) } : undefined;
      return finish(ctx, p, a.item, { move: f.move, ended: f.ended, run: { summary: f.summary, proof: f.proof ?? [], ...(f.handoff !== undefined ? { handoff: f.handoff } : {}), ...(f.seconds !== undefined ? { seconds: f.seconds } : {}), ...(cost ? { cost } : {}) } }, key);
    }
    case 'ask':
      return ask(ctx, p, a.item, a.ask!, key, { header: a.header, why: a.why, choices: a.choices, multi: a.multi, words: a.words, fields: a.fields, send: a.send, asks: a.asks, stuck: a.stuck, detail: a.detail, reword: a.reword, explain: a.explain, work: a.work });
    case 'withdraw':
      return withdrawQuestion(ctx, p, a.item, a.withdraw!, key);
    case 'task':
      return fileStep(ctx, p, a.item, a.task!, key);
    case 'measure':
      return measure(ctx, p, a.item, { value: a.measure!, note: a.note }, key);
    case 'checkpoint':
      return keepCheckpoint(ctx, p, a.item, { checkpoint: a.checkpoint!.id, occurrence: a.checkpoint!.round, fields: a.checkpoint!.fields }, key);
    case 'discard':
      return discard(ctx, p, a.item, a.discard!, key);
    case 'restore':
      return restore(ctx, p, a.item, a.restore!, key);
    case 'holds':
      return holds(ctx, p, a.item, { note: a.holds!.note, change: a.holds!.change, version: a.holds!.version }, key);
    case 'tick':
      return tick(ctx, p, a.item, a.tick!, key);
    case 'showcase':
      return showcase(ctx, p, a.item, a.showcase === false ? { remove: true } : a.showcase!, key);
    case 'promote':
      return reshape(ctx, p, a.item, { do: 'promote', ...a.promote! }, key);
    case 'demote':
      return reshape(ctx, p, a.item, { do: 'demote', ...a.demote! }, key);
    case 'split':
      return reshape(ctx, p, a.item, { do: 'split', ...a.split! }, key);
    case 'merge':
      return reshape(ctx, p, a.item, { do: 'merge', ...a.merge! }, key);
    case 'stamp':
      return stamp(ctx, p, a.item, a.stamp!, key);
    case 'starter':
      return markStarter(ctx, p, a.item, a.starter!);
    case 'note_edit':
      return editNote(ctx, p, a.item, a.note_edit!, key);
    case 'note_retract':
      return retractNote(ctx, p, a.item, a.note_retract!, key);
    case 'note_settle':
      return settleNote(ctx, p, a.item, a.note_settle!, key);
    case 'note_reopen':
      return reopenNote(ctx, p, a.item, a.note_reopen!, key);
    case 'suggest':
      return suggest(ctx, p, a.item, a.suggest!, key);
    case 'align':
      return align(ctx, p, a.item, a.align!, key);
    case 'detach':
      return detach(ctx, p, a.item, a.detach!, key);
    case 'attach': {
      const body = await attachedBytes(ctx, p, a.attach!.name, a.attach!.data);
      return attach(ctx, p, a.item, { name: a.attach!.name, contentType: itemFileType(a.attach!.name, a.attach!.contentType ?? ''), body, caption: a.attach!.caption, shot: a.attach!.shot }, key);
    }
  }
  if (a.note === undefined) throw badRequest('an action names what to do: move, hold, release, watch, place, measure, note, attach, link, or unlink');
  return note(ctx, p, a.item, a.note, key, { from: a.from, to: a.to, audience: a.audience, draft: a.draft, files: a.files, ...(isAgent(p) ? { reader: noteIsForPerson(a, true) ? 'person' : 'agent' } : {}), replyTo: a.reply_to, replaces: a.replaces, sendTo: a.send_to, answerFrom: a.answer_from });
}

/** Whether an action changes the item's own fields: a title, labels, an owner. With a move, labels and an owner are the values it saves as it moves. */
const changesFields = (a: Action): boolean => a.title !== undefined || a.private !== undefined || (a.move === undefined && (a.labels !== undefined || a.owner !== undefined));
/** The key of the note beside such a change, which is an event of its own. */
const noteKey = (key: string): string => `${key}:note`;

/** What the door made of an action before it runs: the action, or the refusal its words met. */
type Ready = { readonly through: Through & { readonly action: Action & { readonly key: string } } } | { readonly refused: unknown };

/** Takes an action to the door, unless this same write was made before. */
async function ready(ctx: AppContext, p: Principal, a: Action): Promise<Ready> {
  const keyed = { ...a, key: a.key ?? randomId() };
  try {
    const before = a.key !== undefined && (await repeat(ctx, p, a.key));
    const through = before ? { action: keyed, was: {}, said: '' } : await throughDoor(ctx, p, keyed);
    return { through: { ...through, action: { ...through.action, key: keyed.key } } };
  } catch (refused) {
    return { refused };
  }
}

/** Runs an action the door let through, keeping the first words of any the hub said again. Words the act itself refuses go through as they came: the work never stops over wording. */
async function runReady(ctx: AppContext, p: Principal, a: Action, r: Ready): Promise<WriteAnswer> {
  if ('refused' in r) throw r.refused;
  const { action, was, said, cardRead } = r.through;
  if (!Object.keys(was).length) {
    const done = await act(ctx, p, action);
    if (cardRead) await readAtDoor(ctx, p.orgId, action.key);
    return said ? { ...done, line: `${done.line}${said}` } : done;
  }
  let done: WriteAnswer;
  try {
    done = await act(ctx, p, action);
  } catch (err) {
    if (!(err instanceof HttpError) || err.status !== 400) throw err;
    return act(ctx, p, { ...a, key: action.key });
  }
  await keepFirst(ctx, p.orgId, changesFields(action) ? noteKey(action.key) : action.key, was);
  if (cardRead) await readAtDoor(ctx, p.orgId, action.key);
  return { ...done, line: `${done.line}${said}` };
}

/** One action, through the door and run. */
export const runAction = async (ctx: AppContext, p: Principal, a: Action): Promise<WriteAnswer> => runReady(ctx, p, a, await ready(ctx, p, a));

/** An answer with each thing it names linked once, as the reader may open it (VAN-0005). */
async function linked(ctx: AppContext, p: Principal, answer: string): Promise<string> {
  return linkKeys(answer, await linksFor(ctx, p, keysIn(answer)));
}

/**
 * One line per action, starting with the item it acted on as a ready link,
 * `[KEY (Title)](url)`, the first time the answer names it, and every other
 * thing it names linked once (VAN-0005).
 */
async function actionLines(ctx: AppContext, p: Principal, said: readonly { readonly line: string; readonly key?: string | undefined }[]): Promise<string> {
  const links = await linksFor(ctx, p, keysIn(...said.map((s) => s.line), ...said.flatMap((s) => (s.key ? [s.key] : []))));
  const seen = new Set<string>();
  return said
    .map((s) => {
      const hit = s.key && !seen.has(s.key) ? links.get(s.key) : undefined;
      if (!s.key) return linkKeys(s.line, links, seen);
      seen.add(s.key);
      const at = s.line.indexOf(s.key);
      const named = hit ? `[${s.key}${noteOf(hit)}](${hit.url})` : s.key;
      if (at < 0) return hit ? `${named}: ${linkKeys(s.line, links, seen)}` : linkKeys(s.line, links, seen);
      return `${linkKeys(s.line.slice(0, at), links, seen)}${named}${linkKeys(s.line.slice(at + s.key.length), links, seen)}`;
    })
    .join('\n');
}

export function registerItemTools(server: McpServer, ctx: AppContext, p: Principal): void {
  const guarded = guardFor(ctx.log.child({ surface: 'mcp', userId: p.userId }));
  server.registerTool(
    ITEM.name,
    { description: ITEM.description, inputSchema: ITEM.shape },
    guarded<{ actions: Action[] }>(ITEM.name, async ({ actions }) => {
      const said: { readonly line: string; readonly key?: string }[] = [];
      let failed = 0;
      // The reader takes a few seconds, so it reads every action at once; the actions still run in order.
      const doors = await Promise.all(actions.map((a) => ready(ctx, p, a)));
      for (const [i, a] of actions.entries()) {
        try {
          const r = await runReady(ctx, p, a, doors[i]!);
          said.push({ line: r.line, ...(r.key ? { key: r.key } : {}) });
        } catch (err) {
          failed += 1;
          said.push({ line: `${a.item ?? 'command'}: ${refusalText(err)}` });
        }
      }
      return text(await actionLines(ctx, p, said), failed === actions.length);
    }),
  );
  server.registerTool(
    QUEUE.name,
    { description: QUEUE.description, inputSchema: QUEUE.shape },
    guarded<{ kinds?: string[] | undefined; limit?: number | undefined }>(QUEUE.name, async ({ kinds, limit }) => text(await linked(ctx, p, queueText(await queue(ctx, p, { ...(kinds ? { kinds } : {}), ...(limit ? { limit } : {}) }))))),
  );
  server.registerTool(
    LEASE.name,
    { description: LEASE.description, inputSchema: LEASE.shape },
    guarded<LeaseAct>(LEASE.name, async (act) => text(await leaseAct(ctx, p, act))),
  );
  server.registerTool(
    WORK_IMPORT.name,
    { description: WORK_IMPORT.description, inputSchema: WORK_IMPORT.shape },
    guarded<{ reader: string; kind: string; text?: string | undefined; mapping?: string | undefined; dryRun?: boolean | undefined }>(WORK_IMPORT.name, async ({ reader, kind, text: md, mapping, dryRun }) => {
      if (reader !== 'markdown') return text(`a tracker is read where its token is: call ${WORK_IMPORT.name} through the Vantage bridge on a machine that holds a token file, which reads the tracker and sends its tickets here in batches`, true);
      const r = await runImport(ctx, p, { reader, kind, ...(md !== undefined ? { text: md } : {}), ...(mapping !== undefined ? { mapping } : {}), phase: 'items', dryRun: dryRun ?? false });
      return text('lines' in r ? r.lines.join('\n') : importText(r));
    }),
  );
}

/** An attached file's bytes as sent: base64, or a file named in its place; a path is answered with an upload address, never stored as the file. */
async function attachedBytes(ctx: AppContext, p: Principal, name: string, data: string): Promise<Uint8Array> {
  return (await namedFile(ctx, p, name, data)) ?? Uint8Array.from(Buffer.from(data.trim(), 'base64'));
}
