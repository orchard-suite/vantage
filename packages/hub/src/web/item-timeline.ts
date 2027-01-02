/**
 * An item's timeline (VAN-5017): one stream of what people, agents, and
 * proof did, oldest first, each entry saying who did it and every field it
 * changed, old to new. The events are the item's own log (VAN-3006); this
 * file folds them in order, keeping what each field held, so a change reads
 * "Size: S to M" without a second store. The page's history
 * (item-history-model.ts) is laid out from it, and its notes
 * (item-notes.ts) from the same rows, read once.
 * What a tracker's people did (its history and comments, VAN-3090) reads as
 * theirs, at the tracker's time, and the stream is in the order things
 * happened; the mirror's own writes read as the tracker.
 */
import { sharesText } from '../tracking/shares.ts';
import { once } from '../load/loader.ts';
import type { RoundRow } from '../tracking/item-runs.ts';
import { TIME_SEEN, timeSeenBy } from '../tracking/time-seen.ts';
import type { AppContext } from '../context.ts';
import type { Found } from '../tracking/access.ts';
import { STEP_FOUND } from '../tracking/question-shape.ts';
import { NEXT_ROUND, type EventData, type LabelValue, type LinkRel, type Owner, type Said } from '../tracking/state.ts';
import { DONE, RELEASED, stateWords, RUN_ACTED, RUN_ENDED, joinedText, nextText, openedText, taggedText } from '../tracking/event-text.ts';
import { playText } from '../tracking/ticket-play.ts';
import { maskedWords, withheldWords } from '../tracking/masked.ts';
import { people } from '../tracking/read.ts';
import { agentsShown, type AgentRef, type ShownOf } from '../auth/agents-shown.ts';
import type { AgentShown } from '../auth/agent-shown.ts';
import { ownerKey, ownerLabels } from '../tracking/owner.ts';
import { linkText } from '../tracking/links.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { RULE_SURFACE } from '../tracking/rules.ts';
import { noteText, withNote } from '../tracking/note-sql.ts';
import { FIRST_WORDS, firstText } from '../writing/first-words.ts';

/** An event whose note was retracted: what it did stays, its words go. */
function withoutNote(d: EventData): EventData {
  if (d.type === 'moved' || d.type === 'measured') {
    const { note: _note, ...rest } = d;
    return rest;
  }
  return d.type === 'attested' ? { ...d, note: '' } : d;
}

/** How a new link reads: what it links to, and what that is to this item. */
function linkedText(rel: LinkRel, target: string): string {
  if (rel === 'became') return `turned into ${target}`;
  if (rel === 'came-from') return `linked it to ${target}, where it came from`;
  if (rel === 'part-of') return `made it part of ${target}`;
  if (rel === 'waits-on') return `made it wait on ${target}`;
  if (rel === 'duplicates') return `marked it a copy of ${target}`;
  if (rel === 'threatens') return `marked it a risk to ${target}`;
  if (rel === 'follows') return `carried it on from ${target}`;
  if (rel === 'about') return `said it is about ${target.slice(target.indexOf(':') + 1)}`;
  return `linked it to ${target}`;
}

/** Who wrote an entry: a person, an agent for a person, the hub acting on proof, a tracker's mirror, or a rule of the item's kind (VAN-3176). */
export type TimelineBy = 'person' | 'agent' | 'proof' | 'tracker' | 'rule';

export interface FieldChange {
  readonly field: string;
  /** Absent when the field was not set. */
  readonly from?: string;
  readonly to?: string;
}

export interface TimelineEntry {
  readonly at: string;
  /** Its event's place in the log: a note's id. */
  readonly position?: number;
  readonly by: TimelineBy;
  /** The person's address, the agent's label, or "Vantage". */
  readonly who: string;
  /** For an agent: the person it acts for; for a rule, who pressed its button. */
  readonly for?: string;
  /** For an agent: how a page draws it. */
  readonly shown?: AgentShown;
  /** What happened, in a few words, with no one named. */
  readonly what: string;
  readonly changes: readonly FieldChange[];
  /** A note, a question, a run's summary, or why, as Markdown. */
  readonly text?: string;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly first?: string;
  /** A run's proof: commits, releases, links. */
  readonly proof?: readonly string[];
}

/** One stored event, with who made it already named. */
export interface RawEvent {
  readonly at: string;
  /** Its place in the feed: a note's id. */
  readonly position?: number;
  readonly data: EventData;
  readonly actor?: string;
  readonly agent?: string;
  /** That agent as a page draws it. */
  readonly shown?: AgentShown;
  /** Set when a tracker's mirror wrote it: the tracker. */
  readonly tracker?: string;
  /** A rule of the item's kind made it, and who pressed its button, when someone did. */
  readonly rule?: { readonly pressed?: string | undefined };
  /** Each link's target as a person reads it, by target. */
  readonly target?: string;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly first?: string | undefined;
}

const label = (v: LabelValue | null | undefined): string | undefined => (v === null || v === undefined || v === '' ? undefined : Array.isArray(v) ? v.join(', ') : String(v));
/** What the hub's own sweep does, whoever's write it guards. */
const KEPT_OUT: ReadonlySet<string> = new Set(['masked', 'withheld']);
/** The hub's own label names, as a page says them (VAN-0010); a label a space made keeps its own name. */
const PLAIN_LABELS: Readonly<Record<string, string>> = { horizon: 'When' };
const fieldName = (k: string): string => PLAIN_LABELS[k] ?? k.charAt(0).toUpperCase() + k.slice(1);
const change = (field: string, from: string | undefined, to: string | undefined): FieldChange[] => (from === to ? [] : [{ field, ...(from !== undefined ? { from } : {}), ...(to !== undefined ? { to } : {}) }]);

/**
 * Folds an item's events, oldest first, into entries. `owners` names each
 * owner by its key and `names` each person by id, so a change of owner or
 * holder reads old to new. Events that only move its place in a list are
 * left out: they change nothing a reader follows.
 */
export function foldTimeline(events: readonly RawEvent[], names: ReadonlyMap<string, string>, owners: ReadonlyMap<string, string>): TimelineEntry[] {
  // A note reads as its newest edit says, and one taken back leaves with its words; that both happened stays.
  const edits = new Map<number, string>();
  const retracted = new Set<number>();
  const drafts = new Set<number>();
  for (const e of events) {
    if ((e.data.type === 'noted' || e.data.type === 'moved') && e.data.draft && e.position !== undefined) drafts.add(e.position);
    if (e.data.type === 'note-edited') edits.set(e.data.note, e.data.text);
    if (e.data.type === 'note-retracted') retracted.add(e.data.note);
    if (e.data.type === 'note-audience' && e.data.sent) drafts.delete(e.data.note);
  }
  // A draft nobody sent keeps its words here once it is thrown away: what would have gone out is part of the request's story (VAN-3163).
  for (const d of drafts) retracted.delete(d);
  let state: string | undefined;
  let title: string | undefined;
  let owner: string | undefined;
  let scope: string | undefined;
  let holders: string[] = [];
  let labels: Record<string, LabelValue> = {};
  const out: TimelineEntry[] = [];
  const nameOf = (id: string): string => names.get(id) ?? 'a person';
  let tracker: string | undefined;
  // Who asked, as the newest word on it says: a mirror may learn the reporter after it brought the item in.
  const asker = events.reduce<string | null>((a, e) => (e.data.type === 'created' ? e.data.askerId : e.data.type === 'mirrored' && e.data.askerId !== undefined ? e.data.askerId : a), null);
  // A tracker's history says each change with who and when; the mirror's own reads of it would say them twice.
  const history = events.some((e) => e.data.type === 'tracked');
  const ownerName = (o: Owner | null | undefined): string | undefined => (o ? (owners.get(ownerKey(o)) ?? 'someone') : undefined);
  const setLabels = (next: Readonly<Record<string, LabelValue | null>>): FieldChange[] => {
    const cs: FieldChange[] = [];
    const merged = { ...labels };
    for (const [k, v] of Object.entries(next)) {
      cs.push(...change(fieldName(k), label(labels[k]), label(v)));
      if (v === null) delete merged[k];
      else merged[k] = v;
    }
    labels = merged;
    return cs;
  };
  const held = (next: string[]): FieldChange[] => {
    const from = holders.map(nameOf).join(', ') || undefined;
    holders = next;
    return change('Working on it', from ?? 'Nobody', next.map(nameOf).join(', ') || 'Nobody');
  };
  for (const e of events) {
    const gone = e.position !== undefined && retracted.has(e.position);
    if (gone && e.data.type === 'noted') continue;
    const d = gone ? withoutNote(e.data) : withNote(e.data, e.position !== undefined ? edits.get(e.position) : undefined);
    const place = e.position === undefined ? {} : { position: e.position };
    const by: TimelineBy = e.tracker ? 'tracker' : e.rule ? 'rule' : e.agent ? 'agent' : e.actor ? 'person' : 'proof';
    const who = e.tracker ? trackerName(e.tracker) : (e.agent ?? e.actor ?? 'Vantage');
    const base = { at: e.at, ...place, by, who, ...(e.agent && e.actor ? { for: e.actor } : e.rule?.pressed ? { for: e.rule.pressed } : {}), ...(e.agent && e.shown ? { shown: e.shown } : {}), ...(e.first && !gone ? { first: e.first } : {}) };
    const push = (what: string, changes: FieldChange[] = [], extra: Partial<Pick<TimelineEntry, 'text' | 'proof'>> = {}): void => {
      out.push({ ...base, what, changes, ...extra });
    };
    // What a person said or did in the tracker is theirs, at the tracker's time.
    const theirs = (s: Said, what: string, changes: FieldChange[] = [], extra: Partial<Pick<TimelineEntry, 'text'>> = {}): void => {
      out.push({ at: s.at, ...place, by: 'person', who: s.by ? (names.get(s.by) ?? s.name) : s.name, what, changes, ...extra });
    };
    switch (d.type) {
      case 'created':
        state = d.state;
        title = d.title;
        owner = ownerName(d.owner);
        scope = d.scope ?? undefined;
        labels = { ...d.labels };
        tracker = d.imported?.tracker;
        if (d.imported && asker) out.push({ at: d.imported.opened, by: 'person', who: nameOf(asker), what: `opened it in ${trackerName(d.imported.tracker ?? 'its tracker')}`, changes: [] });
        push(d.imported ? `brought it in from ${d.imported.ticket}` : 'created it', [...change('State', undefined, d.state), ...(owner ? change('Owner', undefined, owner) : []), ...Object.entries(d.labels).flatMap(([k, v]) => change(fieldName(k), undefined, label(v)))]);
        break;
      case 'changed': {
        const cs = [...(d.title !== undefined ? change('Title', title, d.title) : []), ...(d.labels ? setLabels(d.labels) : []), ...(d.revision !== undefined ? change('Version', undefined, d.revision) : [])];
        if (d.title !== undefined) title = d.title;
        push(d.bodyId && !cs.length ? 'edited what the work is' : d.bodyId ? 'changed it and edited what the work is' : 'changed it', cs);
        break;
      }
      case 'moved': {
        const cs = change('State', state ?? d.from, d.to);
        state = d.to;
        push(d.question ? (d.options ? `asked, offering ${d.options.join(', ')}` : 'asked') : d.answer !== undefined ? `answered ${d.answer}` : d.grade ? DONE[d.grade] : 'moved it', cs, d.note ? { text: d.note } : {});
        break;
      }
      case 'asked':
        push(d.choices ? `asked, offering ${d.choices.map((c) => c.label).join(', ')}` : d.options ? `asked, offering ${d.options.join(', ')}` : 'asked', [], { text: d.text });
        break;
      case 'answered':
        push(d.answer === STEP_FOUND ? 'found a step done' : d.answer !== undefined ? `answered ${d.answer}` : d.picks ? `answered ${d.picks.join(', ')}` : d.files && !d.text ? `answered with ${d.files.length === 1 ? 'a picture' : `${d.files.length} pictures`}` : 'answered', [], d.text ? { text: d.text } : {});
        break;
      case 'withdrawn':
        push('withdrew its question', [], { text: d.note });
        break;
      case 'reworded':
        push('reworded its question', [], { text: d.text });
        break;
      case 'explain-asked':
        push('pressed Explain on its card');
        break;
      case 'explained':
        push('explained its card', [], { text: d.text });
        break;
      case 'heard':
        push(`heard from ${d.by} that a thing a step watches changed`, [], { text: d.thing });
        break;
      case 'renumbered':
        push('gave it a new key', change('Key', d.from, d.key));
        break;
      case 'rekinded':
        push(d.workspaceId ? 'moved it to another space' : 'changed what kind of work it is', change('State', state ?? d.state, d.state));
        state = d.state;
        break;
      case 'relocated':
        push('moved it to another part of its space', [], d.why ? { text: d.why } : {});
        break;
      case 'restated':
        push('updated it after its steps changed', change('State', state ?? d.from, d.to));
        state = d.to;
        break;
      case 'mirrored': {
        const cs = [...(d.state !== undefined ? change('State', state, d.state) : []), ...(d.title !== undefined ? change('Title', title, d.title) : []), ...(d.labels ? setLabels(d.labels) : []), ...(d.owner !== undefined ? change('Owner', owner, ownerName(d.owner)) : [])];
        if (d.state !== undefined) state = d.state;
        if (d.title !== undefined) title = d.title;
        if (d.owner !== undefined) owner = ownerName(d.owner);
        // A read that only learned when the tracker last changed the ticket changed nothing here.
        if (!history && (cs.length || !d.tracked || d.bodyId || d.contacts)) push('read a change from its tracker', cs);
        break;
      }
      case 'tracked':
        theirs(d.said, `changed it in ${trackerName(tracker ?? 'its tracker')}`, d.changes.map((c) => ({ field: c.field, ...(c.from !== undefined ? { from: c.from } : {}), ...(c.to !== undefined ? { to: c.to } : {}) })));
        break;
      case 'relabeled':
        push('updated it after its steps changed', setLabels(d.labels));
        break;
      case 'graded':
        push(DONE[d.grade], [], d.note ? { text: d.note } : {});
        break;
      case 'reached':
        push(d.reach ? `code reached ${stateWords(d.reach.stage ?? (d.reach.class === 'done' ? 'released' : 'landed'))}` : 'code is no longer there');
        break;
      case 'claimed':
        push(d.back ? 'picked it back up' : 'started working on it', held(holders.includes(d.userId) ? holders : [...holders, d.userId]));
        break;
      case 'renewed':
        break;
      case 'held':
        push('started working on it', held(holders.includes(d.userId) ? holders : [...holders, d.userId]));
        break;
      case 'released':
        push(d.how ? RELEASED[d.how] : 'stopped working on it', held(holders.filter((h) => h !== d.userId)));
        break;
      case 'watched':
        // The watch an asker starts with is part of the filing, and no news of its own. An import from before `asked` set it by name.
        if (!d.asked) push(names.has(d.userId) && names.get(d.userId) !== e.actor ? `set ${nameOf(d.userId)} to watch it` : 'started watching it');
        break;
      case 'unwatched':
        push('stopped watching it');
        break;
      case 'noted':
        if (d.said) theirs(d.said, `commented in ${trackerName(tracker ?? 'its tracker')}`, [], { text: d.text });
        else if (d.outside) out.push({ ...place, at: base.at, by: 'person', who: d.outside, what: 'answered by email', changes: [], text: d.text });
        else push(d.sent ? `sent a note by email to ${d.sent.map((x) => x.to).join(', ')}` : d.to ? (d.to === NEXT_ROUND ? "wrote to the agent's next try" : 'wrote to the agent') : d.draft && d.re !== undefined ? 'wrote a draft reply' : d.re !== undefined ? 'replied to a note' : d.replaces !== undefined ? 'wrote a note in place of an earlier one' : d.draft ? 'wrote a draft reply' : 'added a note', [], { text: d.text });
        break;
      case 'note-edited':
        // What a note said before stays readable, unless the note was taken back with its words.
        push(drafts.has(d.note) ? 'changed the draft reply' : 'edited a note', [], d.was && !retracted.has(d.note) ? { text: `It said: ${d.was}` } : {});
        break;
      case 'note-settled':
        push('settled a note', [], d.outcome ? { text: d.outcome } : {});
        break;
      case 'rated':
        push(`gave it ${d.stars} of 5`, [], d.text ? { text: d.text } : {});
        break;
      case 'note-reopened':
        push('opened a note again');
        break;
      case 'note-audience':
        push(d.sent ? `sent the draft reply${d.sent === 'changed' ? ', with its words changed' : ''}` : d.audience === 'public' ? 'made a note public' : 'kept a note for the team');
        break;
      case 'next':
        push(nextText(d.step));
        break;
      case 'play':
        push(playText(d));
        break;
      case 'opened':
        push(openedText(d.open));
        break;
      case 'joined':
        push(joinedText(d, names.get(d.userId)));
        break;
      case 'note-retracted':
        push(drafts.has(d.note) ? 'threw the draft reply away' : 'took a note back', [], d.reason ? { text: d.reason } : {});
        break;
      // A run's steps live in its runs panel; the timeline keeps its start, its end, and what a person did about it (VAN-3065).
      case 'run-started':
        push(`started try ${d.round}`);
        break;
      case 'run-stepped':
        break;
      case 'unasked':
        push(`took it off its person's Inbox: ${d.ask}`, [], { text: d.note });
        break;
      case 'told':
        push(d.again ? 'pressed Start' : d.quiet ? 'looked at it again' : 'told the conversation that wrote it what moved', [], { text: d.news });
        break;
      case 'run-ended':
        push(`finished its try: ${RUN_ENDED[d.outcome]}`, [], { ...(d.summary ? { text: d.summary } : {}), ...(d.commits?.length || d.pulls?.length ? { proof: [...(d.commits ?? []), ...(d.pulls ?? [])] } : {}) });
        break;
      case 'run-acted':
        push(`${RUN_ACTED[d.act]} the agent`);
        break;
      case 'measured':
        push(`measured ${d.value}`, [], d.note ? { text: d.note } : {});
        break;
      case 'confidence':
        push(`said confidence is ${d.level}`, [], d.note ? { text: d.note } : {});
        break;
      case 'checkpoint':
        push(`${d.sent ? 'sent' : d.draft ? 'drafted' : 'kept'} ${d.checkpoint} for ${d.occurrence}`);
        break;
      case 'attested':
        push(`attested ${d.points > 0 ? '+' : ''}${d.points} points`, [], { text: d.note });
        break;
      case 'attached':
        push(`attached ${d.name}${d.caption ? `: ${d.caption}` : ''}`);
        break;
      case 'detached':
        push(`removed ${d.name}`, [], d.note ? { text: d.note } : {});
        break;
      case 'showcased':
        if (d.verdict === 'asked') push('asked for a showcase', [], d.audience ? { text: `For ${d.audience}` } : {});
        else if (d.verdict === 'unasked') push('took back the ask for a showcase');
        else push(d.verdict === 'made' ? 'made its showcase' : d.removed ? 'removed its showcase' : 'gave it no showcase', [], { text: d.verdict === 'made' ? d.sentence : d.reason });
        break;
      case 'placed':
      case 'against':
        break;
      case 'tagged':
        push(taggedText(d));
        break;
      case 'allocated':
        push(sharesText(d.shares));
        break;
      case 'planned':
        if (!d.moved) push(d.was ? `moved it from ${d.was} to ${d.named}` : d.plan ? `put it in ${d.named}` : `took it out of ${d.named}`);
        break;
      case 'linked':
        push(linkedText(d.rel, e.target ?? d.target));
        break;
      case 'unlinked':
        push(`removed the link to ${e.target ?? d.target}`);
        break;
      case 'ran':
        push('reported its work', [], { text: d.run.summary, ...(d.run.proof.length ? { proof: d.run.proof } : {}) });
        break;
      case 'erased':
        push('erased part of its history', [], { text: d.reason });
        break;
      case 'masked':
        push(maskedWords(d));
        break;
      case 'withheld':
        push(withheldWords(d));
        break;
      case 'discarded':
        push('discarded it', [], { text: d.note });
        break;
      case 'restored':
        push('restored it', [], d.note ? { text: d.note } : {});
        break;
      case 'assigned': {
        const next = ownerName(d.owner);
        push(next ? 'gave it an owner' : 'left it with no owner', change('Owner', owner ?? 'Nobody', next ?? 'Nobody'));
        owner = next;
        break;
      }
      case 'delegated':
        push(d.to ? (d.to.agentId ? 'gave it to one agent' : d.to.userId ? 'gave it to their own agents' : "gave it to the owner's agents") : 'took it back from the agents');
        break;
      case 'scoped':
        push('moved it to another area', change('Area', scope ?? 'its space', d.scope ?? 'its space'));
        scope = d.scope ?? undefined;
        break;
    }
  }
  // In the order things happened: a tracker's entries carry its own times, the rest the hub's.
  return out.map((e, i) => ({ e, i })).sort((a, b) => a.e.at.localeCompare(b.e.at) || a.i - b.i).map((x) => x.e);
}

/** The people an event names beyond who wrote it: a holder, an asker, or who said it in a tracker. */
function peopleIn(d: EventData): (string | null)[] {
  switch (d.type) {
    case 'claimed':
    case 'held':
    case 'released':
    case 'watched':
    case 'joined':
      return [d.userId];
    case 'created':
    case 'mirrored':
      return [d.askerId ?? null];
    case 'noted':
      return [d.said?.by ?? null];
    case 'tracked':
      return [d.said.by];
    default:
      return [];
  }
}

/** The most events a page folds; an item with more starts its timeline at the newest of them. */
const TIMELINE_MAX = 500;

/** An item's event as its page reads it. */
export interface LogRow extends RoundRow {
  readonly surface: string | null;
  readonly agent_id: string | null;
  readonly run: string | null;
  /** What its agent first wrote, where the hub said it again in plainer words. */
  readonly was: Record<string, string> | null;
}

/** The newest of an item's history its reader may see, oldest first: what its timeline folds, read once a request. */
function historyOf(ctx: AppContext, f: Found): Promise<LogRow[]> {
  return once(`item history\n${f.item.id}\n${f.caller.userId}`, ['item_events', 'items', 'item_rows'], async () =>
    ctx.dbRead.query<LogRow>(
      `select e.*, ${FIRST_WORDS} as was from (select at, actor_id, agent_id, data, position, run, surface, org_id, idempotency_key from item_events e where item_id = $1 and ${TIME_SEEN('e', 2)} order by position desc limit ${TIMELINE_MAX}) e order by position`,
      [f.item.id, await timeSeenBy(ctx.dbRead, { orgId: f.item.orgId, userId: f.caller.userId, teamIds: f.caller.teamIds, estate: f.caller.estate === true })],
    ),
  );
}

/** The item's history where its page holds all of it, for the page's other lists; none for one longer than a page folds. */
export const wholeHistory = async (ctx: AppContext, f: Found): Promise<readonly RoundRow[] | undefined> => (f.item.events <= TIMELINE_MAX ? historyOf(ctx, f) : undefined);

/** Who pressed the button that started each of these runs of a rule, by run; a run an event or a time started has nobody. */
async function pressedBy(ctx: AppContext, runs: readonly string[]): Promise<Map<string, string>> {
  if (!runs.length) return new Map();
  const rows = await ctx.dbRead.query<{ id: string; by: string }>("select id, cause ->> 'by' as by from rule_runs where id = any($1::text[]) and cause ? 'press'", [[...new Set(runs)]]);
  const names = await people(ctx, rows.map((r) => r.by));
  return new Map(rows.map((r) => [r.id, names.get(r.by) ?? 'a person']));
}

/** An item's timeline, with the rows it folds and how it names who wrote each: the page's notes are read from the same. */
export interface Timeline {
  readonly entries: readonly TimelineEntry[];
  /** How many of its oldest events it leaves out. */
  readonly older: number;
  readonly rows: readonly LogRow[];
  /** The label of each person, app, and connector in the rows, by id. */
  readonly names: ReadonlyMap<string, string>;
  readonly agents: ShownOf;
  /** The tracker the item came from. */
  readonly tracker?: string;
}

/** The names of the apps that write items for a program, by the id their writes carry. */
export async function appNames(ctx: AppContext, orgId: string, ids: readonly (string | null)[]): Promise<ReadonlyMap<string, string>> {
  if (!ids.some((id) => id?.startsWith('app:'))) return new Map();
  return new Map((await ctx.dbRead.query<{ id: string; name: string }>("select 'app:' || client_id as id, name from item_apps where org_id = $1", [orgId])).map((a) => [a.id, a.name]));
}

/** An item's timeline from its log, oldest first. */
export async function timelineOf(ctx: AppContext, f: Found): Promise<Timeline> {
  const rows = await historyOf(ctx, f);
  const refOf = (r: LogRow): AgentRef => ({ agent: r.agent_id, run: r.run, user: r.actor_id });
  const source = rows.find((r) => r.data.type === 'created')?.data;
  const tracker = source?.type === 'created' ? source.imported?.tracker : undefined;
  const [known, agents, owners] = await Promise.all([
    people(ctx, rows.flatMap((r) => [r.actor_id, ...peopleIn(r.data)])),
    agentsShown(ctx.dbRead, f.item.orgId, rows.filter((r) => r.agent_id).map(refOf)),
    ownerLabels(ctx.dbRead, rows.map((r) => (r.data.type === 'created' || r.data.type === 'assigned' || r.data.type === 'mirrored' ? (r.data.owner ?? null) : null))),
  ]);
  const pressed = await pressedBy(ctx, rows.flatMap((r) => (r.surface?.startsWith(RULE_SURFACE) ? [r.surface.slice(RULE_SURFACE.length)] : [])));
  const names = new Map([...known, ...(await appNames(ctx, f.item.orgId, rows.map((r) => r.actor_id)))]);
  const targets = new Map<string, string>();
  for (const r of rows) {
    if ((r.data.type === 'linked' || r.data.type === 'unlinked') && !targets.has(r.data.target)) targets.set(r.data.target, await linkText(ctx, r.data.rel as LinkRel, r.data.target).catch(() => r.data.type === 'linked' || r.data.type === 'unlinked' ? r.data.target : ''));
  }
  const events = rows.map((r): RawEvent => ({
    ...(r.was ? { first: firstText(r.was) } : {}),
    at: new Date(r.at).toISOString(),
    position: Number(r.position),
    data: r.data,
    ...(tracker && r.actor_id?.startsWith('connector:') ? { tracker } : r.actor_id && !KEPT_OUT.has(r.data.type) ? { actor: names.get(r.actor_id) ?? 'a person' } : {}),
    ...(r.surface?.startsWith(RULE_SURFACE) ? { rule: { pressed: pressed.get(r.surface.slice(RULE_SURFACE.length)) } } : {}),
    ...(r.agent_id ? { agent: agents(refOf(r)).label, shown: agents(refOf(r)) } : {}),
    ...(r.data.type === 'linked' || r.data.type === 'unlinked' ? { target: targets.get(r.data.target) ?? r.data.target } : {}),
  }));
  return { entries: foldTimeline(events, names, owners), older: Math.max(0, f.item.events - rows.length), rows, names, agents, ...(tracker ? { tracker } : {}) };
}
