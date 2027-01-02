/**
 * What each item event did, in a few plain words, for an item's history, a
 * run's events, the Desk, and the Floor: one wording wherever an event is
 * told. The item's timeline shares the words here.
 */
import type { JoinedEvent } from './asker-shape.ts';
import { sharesText } from './shares.ts';
import type { EventData, LinkRel, ReleaseHow, RunAct, RunOutcome } from './state.ts';
import { NEXT_ROUND } from './state.ts';
import type { NextStep } from './next-step.ts';
import { selfStartText } from './plan-auto.ts';
import { playText } from './ticket-play.ts';
import { STEP_FOUND, stepOfCheck } from './question-shape.ts';
import type { Aligned } from './align-shape.ts';
import type { Grade } from './grade.ts';
import { clockOf, whenText } from '../day.ts';
import { plainText } from '../decisions/lead.ts';
import { evidenceText } from './criteria.ts';
import { wasRenewed, type Renewals } from './renewals.ts';
import { tookText } from './took.ts';
import { endedWords } from './waited-words.ts';
import { maskedWords, withheldWords } from './masked.ts';

/** The first line of a text, short enough for one line of history. */
const line = (text: string): string => text.split('\n')[0]!.slice(0, 160);

/** An alignment in one line: its verdict, the line it goes against, and how its brief opens (VAN-3151). */
export function alignedText(d: Pick<Aligned, 'verdict' | 'brief' | 'line'>): string {
  const head = d.verdict === 'fits' ? 'it fits' : d.line ? `it goes against ${d.line.ref}, "${d.line.quote}"` : 'it goes against them';
  return d.brief ? `${head}. ${line(d.brief)}` : head;
}

/** A suggestion in one line: each value, then the repeat, then what it could not tell (VANR-391). */
export function suggestionText(d: { readonly values: Readonly<Record<string, string | number>>; readonly duplicate?: string | undefined; readonly unsure?: string | undefined; readonly set?: { readonly need: string; readonly title?: string | undefined } | undefined }): string {
  const said = (v: string | number): string | number => (typeof v === 'string' && v.startsWith('new:') ? `${d.set?.title ? `"${d.set.title}", ` : ''}new in ${v.slice(4)}` : v);
  const parts = Object.entries(d.values).filter(([need]) => need !== 'note').map(([need, v]) => `${need.replace(/^(label|link):/, '')} ${said(v)}`);
  return [parts.join(', '), d.duplicate ? `looks like a repeat of ${d.duplicate}` : '', d.unsure ? `unsure: ${d.unsure}` : '', d.set ? `shares one need: ${d.set.need}` : ''].filter(Boolean).join('; ');
}

/** A state as a person reads it: its id with spaces for dashes. */
export const stateWords = (id: string): string => id.replace(/-/g, ' ');

/** How each way of stopping work on an item reads (VAN-3080). */
export const RELEASED: Readonly<Record<ReleaseHow, string>> = {
  finished: 'stopped working on it: the agent finished',
  released: 'stopped working on it',
  exited: 'stopped working on it: its session ended',
  lost: 'stopped working on it: the agent stopped responding',
  lapsed: 'stopped: it timed out',
  stopped: 'stopped the agent',
  rested: 'stopped working on it: its turn ended',
  restarted: 'stopped working on it: its machine started again',
};

/** How each way an item became done reads (VAN-3079). */
export const DONE: Readonly<Record<Grade, string>> = { proven: 'confirmed it is done', approved: 'approved it as done', attested: 'marked it done' };

/** How a person's act on an agent's try reads. */
export const RUN_ACTED: Readonly<Record<RunAct, string>> = { retry: 'retried', refine: 'changed and retried', withdraw: 'withdrawn' };

/** What someone said they do next on a ticket, and by when. */
export const nextText = (s: NextStep): string => (s.what === 'write' ? `said they write again by ${whenText(s.at)}` : `waits for the one who asked until ${whenText(s.at)}`);

/** What opening a request, or making it private again, says it did (VAN-3155). */
export const openedText = (open: boolean): string => (open ? 'opened it to everyone who may file here' : 'made it private');

/** What it says when one more person asks for a request (VAN-3155), named where the reader may know them. */
export const joinedText = (d: Pick<JoinedEvent, 'how'>, who = 'a person'): string => (!d.how ? 'joined it: they ask for it too' : d.how === 'added' ? `added ${who} as someone who asks for it` : `brought in ${who}, who asked for it on a request joined to this one`);

/** How each end of an agent's try reads. */
export const RUN_ENDED: Readonly<Record<RunOutcome, string>> = { done: 'done', failed: 'failed', waiting: 'waiting for a person', aborted: 'stopped', budget: 'out of budget' };

/** What a link says its other end is, in a person's words. */
const relWords = (rel: LinkRel): string => (rel === 'came-from' ? 'where it came from' : rel === 'became' ? 'what it turned into' : rel === 'follows' ? 'the goal it carries on' : rel.replace(/-/g, ' '));

/** A thing as a line names it: the last part of its address, where its own system's name for it sits. */
export const thingName = (address: string): string => decodeURIComponent(address.replace(/[/#?]+$/, '').split(/[/#]/).pop() || address);

/** What an event did, in a few words, with no one named. */
export function eventWhat(d: EventData, renewals?: Renewals | null): string {
  switch (d.type) {
    case 'created':
      return `created it, ${stateWords(d.state)}${d.tookOn ? ', taken on by its filing' : ''}`;
    case 'changed':
      return `changed its ${[d.title !== undefined ? 'title' : '', d.labels ? Object.keys(d.labels).join(', ') : '', d.revision !== undefined ? `version to ${d.revision}` : '', d.bodyId ? 'description' : ''].filter(Boolean).join(', ')}${d.onMove ? ', as its move does' : ''}`;
    case 'moved': {
      const note = d.note ? `: ${line(d.note)}` : '';
      if (d.question) return `asked${note}${d.options ? ` (${d.options.join(' / ')})` : ''}`;
      if (d.answer !== undefined) return `answered${note}`;
      const open = d.open?.length ? `, with ${d.open.length === 1 ? 'a criterion' : `${d.open.length} criteria`} open` : '';
      if (d.onProof) return `closed it on its proof${d.onProof.skipped.length ? `, before anyone made ${d.onProof.skipped.join(', ')}` : ''}${note}`;
      if (d.quiet) return `closed it, since nobody answered${note}`;
      if (d.grade) return `${DONE[d.grade]}${open}${note}`;
      return `moved it from ${stateWords(d.from)} to ${stateWords(d.to)}${d.pin ? ', and kept what it rests on' : ''}${open}${note}`;
    }
    case 'ticked':
      return `met "${line(d.text)}": ${evidenceText(d.evidence)}`;
    case 'unticked':
      return `opened "${line(d.text)}" again${d.note ? `: ${line(d.note)}` : ''}`;
    case 'rechecked':
      return `checked it still holds after what it rests on changed${d.note ? `: ${line(d.note)}` : ''}`;
    case 'stood':
      return `said it stands however ${d.name} is ruled${d.note ? `: ${line(d.note)}` : ''}`;
    case 'mirrored': {
      const parts = [d.title !== undefined ? 'title' : '', d.labels ? 'labels' : '', d.owner !== undefined ? 'owner' : '', d.askerId !== undefined ? 'who asked' : '', d.bodyId ? 'description' : '', d.contacts ? 'contact details' : ''].filter(Boolean);
      if (d.state === undefined && !parts.length && d.tracked) return `read when its tracker last changed it: ${d.tracked.slice(0, 10)}`;
      return `updated from its tracker${d.state !== undefined ? `, now ${stateWords(d.state)}` : ''}${parts.length ? `: ${parts.join(', ')}` : ''}`;
    }
    case 'tracked':
      return `changed ${d.changes.map((c) => c.field).join(', ') || 'it'} in its tracker`;
    case 'renumbered':
      return `took the key ${d.key}; it was ${d.from}`;
    case 'rekinded':
      return d.workspaceId ? `moved to another space, now ${stateWords(d.state)}` : `became another kind of work, now ${stateWords(d.state)}`;
    case 'relocated':
      return `moved it to another part of its space${d.why ? `: ${line(d.why)}` : ''}`;
    case 'restated':
      return `updated it after its steps changed${d.from === d.to ? '' : `, now ${stateWords(d.to)}`}`;
    case 'relabeled': {
      const set = Object.entries(d.labels).filter(([, v]) => v !== null).map(([k, v]) => `${k} set to ${v}`);
      const off = Object.keys(d.labels).filter((k) => d.labels[k] === null).map((k) => `${k} taken off`);
      return `updated it after its steps changed: ${[...set, ...off].join(', ')}`;
    }
    case 'graded':
      return DONE[d.grade];
    case 'reached':
      return d.reach ? `its code is now at ${stateWords(d.reach.stage ?? (d.reach.class === 'done' ? 'released' : 'landed'))}` : 'its code is no longer there';
    case 'held':
      return 'started working on it';
    case 'released':
      return d.how ? `${RELEASED[d.how]}${d.note ? `: ${d.note}` : ''}` : 'stopped working on it';
    case 'watched':
      return d.asked ? 'set its asker to hear each step' : 'started watching it';
    case 'unwatched':
      return 'stopped watching it';
    case 'noted':
      return `${d.re !== undefined ? `answered note ${d.re}` : d.to ? (d.to === NEXT_ROUND ? "wrote to the agent's next try" : 'wrote to the agent') : d.draft ? 'wrote a draft reply' : 'added a note'}${d.replaces !== undefined ? ` in place of note ${d.replaces}` : ''}: ${line(d.text)}${d.from ? ` (from ${d.from})` : ''}${d.sent ? ` (by email to ${d.sent.map((x) => x.to).join(', ')})` : ''}${d.outside ? ` (by email from ${d.outside})` : ''}`;
    case 'note-edited':
      return `edited note ${d.note}: ${line(d.text)}${d.was ? ` (it said: ${line(d.was)})` : ''}`;
    case 'note-settled':
      return `settled note ${d.note}: ${line(d.outcome)}`;
    case 'rated':
      return `rated it ${d.stars} of 5${d.text ? `: ${line(d.text)}` : ''}`;
    case 'note-reopened':
      return `opened note ${d.note} again`;
    case 'note-audience':
      return d.sent ? `sent draft ${d.note} to whoever asked${d.sent === 'changed' ? ', with its words changed' : ', as it was written'}` : d.audience === 'public' ? `made note ${d.note} public` : `kept note ${d.note} for the team`;
    case 'next':
      return nextText(d.step);
    case 'play':
      return playText(d);
    case 'self-start':
      return selfStartText(d);
    case 'opened':
      return openedText(d.open);
    case 'joined':
      return joinedText(d);
    case 'suggested':
      return `suggested for the move to ${stateWords(d.to)}: ${line(suggestionText(d))}`;
    case 'aligned':
      return `weighed it against the program's lines: ${alignedText(d)}`;
    case 'note-retracted':
      return `retracted note ${d.note}${d.reason ? `: ${line(d.reason)}` : ''}`;
    case 'run-started':
      return `started try ${d.round}`;
    case 'run-stepped':
      return `${d.step}: ${d.status}`;
    case 'run-ended':
      return `finished its try: ${RUN_ENDED[d.outcome]}${d.summary ? `. ${line(d.summary)}` : ''}`;
    case 'run-acted':
      return `${RUN_ACTED[d.act]} the agent`;
    case 'confidence':
      return `said confidence is ${d.level}${d.note ? `: ${line(d.note)}` : ''}`;
    case 'attested':
      return `added ${d.points > 0 ? '+' : ''}${d.points} points: ${line(d.note)}`;
    case 'measured':
      return `measured ${d.value}${d.from ? ` from ${d.from}` : ''}${d.note ? `: ${line(d.note)}` : ''}`;
    case 'attached':
      return `attached ${d.name}${d.caption ? `: ${line(d.caption)}` : ''}`;
    case 'detached':
      return `removed ${d.name}${d.note ? `: ${line(d.note)}` : ''}`;
    case 'showcased':
      if (d.verdict === 'asked') return `asked for a showcase${d.audience ? `, for ${line(d.audience)}` : ''}`;
      if (d.verdict === 'unasked') return 'took back the ask for a showcase';
      return d.verdict === 'made' ? `made its showcase: ${line(d.sentence)}` : d.removed ? 'removed its showcase' : `gave it no showcase: ${line(d.reason)}`;
    case 'placed':
      return d.rank === null ? 'took it out of the list order' : 'moved it in the list';
    case 'tagged':
      return taggedText(d);
    case 'allocated':
      return sharesText(d.shares);
    case 'planned':
      return d.moved ? `moved it in ${d.named}` : d.was ? `moved it from ${d.was} to ${d.named}` : d.plan ? `put it in ${d.named}` : `took it out of ${d.named}`;
    case 'linked':
      return `linked ${relWords(d.rel)}${d.why ? `: ${line(d.why)}` : ''}`;
    case 'asked':
      return `asked: ${plainText(line(d.text))}${d.choices ? ` (${d.choices.map((c) => c.label).join(' / ')})` : d.options ? ` (${d.options.join(' / ')})` : ''}`;
    case 'answered': {
      const picked = d.answer ?? d.picks?.join(', ');
      if (picked === STEP_FOUND) return `found a step done${d.text ? `: ${line(d.text)}` : ''}`;
      // Values are what the asker writes where they belong (ORC-2007 point 3), so they read whole.
      const values = d.values && Object.keys(d.values).length ? ` Values: ${Object.entries(d.values).map(([k, v]) => `${k}: ${v.replace(/\n/g, '; ')}`).join('. ')}.` : '';
      const said = `${picked !== undefined ? `: ${line(picked)}` : ''}${d.text ? `${picked !== undefined ? '.' : ':'} ${line(d.text)}` : ''}${values && picked !== undefined && !d.text ? '.' : ''}${values}${d.verify ? `${/[.!?]$/.test(d.text ?? '') ? '' : '.'} The press is no proof: run this now, and meet the line with what it shows: ${line(d.verify)}` : ''}`;
      if (!d.files?.length) return `answered${said}`;
      const pictures = `${d.files.length === 1 ? 'a picture' : `${d.files.length} pictures`}: vantage_read this item's ${d.files.map((x) => `#files/${x.id}`).join(', ')} to look`;
      return said ? `answered${said}${/[.!?]$/.test(said) ? '' : '.'} It came with ${pictures}` : `answered with ${pictures}`;
    }
    case 'withdrawn':
      return `withdrew its question: ${line(d.note)}`;
    case 'reworded':
      return `reworded its question: ${plainText(line(d.text))}`;
    case 'explain-asked':
      return 'pressed Explain on its card';
    case 'explained':
      return `explained its card: ${plainText(line(d.text))}`;
    case 'heard':
      return `heard from ${d.by} that ${thingName(d.thing)}, which a step watches, changed`;
    case 'checked':
      if (stepOfCheck(d.check) !== undefined) return d.pass ? 'looked at a step' : `looked at a step, and it is not done yet${d.error && !d.missing ? `: ${line(d.error)}` : ''}`;
      return `${d.pass ? 'passed' : 'failed'} check ${d.check}${d.error ? `: ${line(d.error)}` : d.read !== undefined ? `, reading ${line(d.read)}` : ''}`;
    case 'switched':
      return `heard that switch ${d.name} is ${d.on ? 'on' : 'off'} for ${d.tier}`;
    case 'waited':
      return `heard that ${d.target} it waits on ${endedWords(d)}${!d.well && d.reason ? `: ${line(d.reason)}` : ''}`;
    case 'unlinked':
      return `removed the link to ${relWords(d.rel)}`;
    case 'unasked':
      return `took it off its person's Inbox (${d.rule}): ${line(d.note)}`;
    case 'told':
      if (d.again) return line(d.news);
      return d.quiet ? `carried it: ${line(d.news)}` : `told the conversation that started it: ${line(d.news)}`;
    case 'go':
      return `started it${d.plan ? ' as part of its plan' : d.walkIn ? ' as a walk-in' : ''}${d.past ? ', past what it waits on' : ''}${d.words ? `: ${line(d.words)}` : ''}`;
    case 'go-off':
      return `stopped carrying it: ${line(d.note)}`;
    case 'go-kept':
      return d.paused ? 'paused it' : d.held ? (d.held === 'right' ? 'waits for a yes from someone who may start builders here' : `waits to start: ${line(d.held)}`) : d.move ? `made it the move of ${d.move === 'machine' ? 'its machine' : d.move === 'proof' ? 'its proof' : d.move === 'held' ? 'a limit' : d.move === 'run' ? 'an agent' : 'its person'}` : 'kept where it stands';
    case 'review':
      return `${d.act === 'open' ? 'opened its review' : d.act === 'skip' ? 'skipped its review' : `finished its review${d.made?.length ? `, and ${d.made.length} comment${d.made.length === 1 ? '' : 's'} became work` : ''}${d.kept?.length ? `, and ${d.kept.length} became ${d.kept.length === 1 ? 'a rule' : 'rules'}` : ''}`}${d.note ? `: ${line(d.note)}` : ''}`;
    case 'woke':
      if (d.words) return `sent the agent that left it back to work${d.seat?.machine ? ` on ${d.seat.machine}` : ''}, and kept it for that agent until ${clockOf(d.until)}`;
      return `woke the session that waited on it${d.seat?.machine ? ` on ${d.seat.machine}` : ''}, and kept it for that session until ${clockOf(d.until)}`;
    case 'split':
      return `split it off from ${d.key}${d.links.length ? `, with ${d.links.length} of its links` : ''}`;
    case 'merged':
      return `took in ${d.key}, with its ${d.notes} note${d.notes === 1 ? '' : 's'} and ${d.links.length} link${d.links.length === 1 ? '' : 's'}`;
    case 'claimed':
      return `${d.back ? 'picked it back up' : 'started working on it'}, until ${clockOf(wasRenewed(d.until, renewals) ? (renewals?.until ?? d.until) : d.until)}${renewals?.n ? `, extended ${renewals.n} time${renewals.n === 1 ? '' : 's'}` : wasRenewed(d.until, renewals) ? ', extended' : ''}${d.estimate ? `, estimated ${tookText(d.estimate * 1000)}` : ''}${d.began ? `, for work it began ${clockOf(d.began)}` : ''}${d.after ? (d.after.how === 'resumed' ? ', as the session that waited on it' : ', as a new session: the one that waited on it was gone') : ''}`;
    case 'renewed':
      return `kept working on it, until ${clockOf(d.until)}`;
    case 'ran':
      return `reported${d.run.ended ? ` work that ended ${clockOf(d.run.ended)}` : ''}: ${line(d.run.summary)}`;
    case 'erased':
      return `erased part of its history: ${line(d.reason)}`;
    case 'masked':
      return maskedWords(d);
    case 'withheld':
      return withheldWords(d);
    case 'discarded':
      return `discarded it: ${line(d.note)}`;
    case 'restored':
      return `restored it${d.note ? `: ${line(d.note)}` : ''}`;
    case 'assigned':
      return `${d.owner ? 'gave it an owner' : 'left it with no owner'}${d.onMove ? ', as its move does' : ''}`;
    case 'delegated':
      return d.to ? (d.to.agentId ? 'gave it to one agent' : d.to.userId ? 'gave it to their own agents' : "gave it to the owner's agents") : d.held ? 'held it back from the agents' : 'took it back from the agents';
    case 'scoped':
      return d.scope ? `moved it to area ${d.scope}` : 'moved it back to its space';
    case 'timed':
      return d.hours ? `logged ${d.hours} h for ${d.day}${d.note ? `: ${line(d.note)}` : ''}` : `took back the time logged for ${d.day}`;
    case 'checkpoint':
      // Never the words: only the person and their manager read a checkpoint's fields (VAN-3161).
      return `${d.sent ? 'sent' : d.draft ? 'drafted' : 'kept'} ${d.checkpoint} for ${d.occurrence}${Object.keys(d.fields).length ? `: ${Object.keys(d.fields).join(', ')}` : ''}`;
    case 'against': {
      const n = Object.keys(d.items).length;
      return `proposed a change to the plan, covering ${n} item${n === 1 ? '' : 's'}`;
    }
  }
}

/** What a tag change did, in a few words, for a history line. */
export function taggedText(d: Extract<EventData, { type: 'tagged' }>): string {
  const parts = [...(d.added?.length ? [`tagged it ${d.added.join(', ')}`] : []), ...(d.removed?.length ? [`took the tag${d.removed.length === 1 ? '' : 's'} ${d.removed.join(', ')} off`] : [])];
  return parts.join(' and ');
}
