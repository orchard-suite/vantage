/**
 * What each item event did, in a few words, for an item's history, a run's
 * events, and the Floor: one wording wherever an event is told.
 */
import type { EventData, ReleaseHow } from './state.ts';
import { NEXT_ROUND } from './state.ts';
import { clockOf } from '../day.ts';
import { relabeledText } from './relabel.ts';
import { claimText, type Renewals } from './renewals.ts';
import { ACTED } from './live-run.ts';

/** The first line of a text, short enough for one line of history. */
const line = (text: string): string => text.split('\n')[0]!.slice(0, 160);

/** How each end of a claim reads in history (VAN-3080). */
const RELEASED: Record<ReleaseHow, string> = {
  finished: 'released: the run finished its work on it',
  released: 'released',
  exited: 'released: its run exited before it finished',
  lost: 'released: its run stopped answering before it finished',
  lapsed: 'released: its claim lapsed before it finished',
  stopped: "stopped the agent's run",
};

/** What an event did, in a few words, with no one named. */
export function eventWhat(d: EventData, renewals?: Renewals | null): string {
  switch (d.type) {
    case 'created':
      return `created in ${d.state}`;
    case 'changed':
      return `changed ${[d.title !== undefined ? 'title' : '', d.labels ? `labels ${Object.keys(d.labels).join(', ')}` : '', d.revision !== undefined ? `revision ${d.revision}` : '', d.bodyId ? 'body' : ''].filter(Boolean).join(', ')}`;
    case 'moved':
      return `${d.question ? 'asked' : d.answer !== undefined ? 'answered' : 'moved'} ${d.from} → ${d.to}${d.grade ? `, done, ${d.grade}` : ''}${d.note ? `: ${line(d.note)}` : ''}${d.options ? ` (${d.options.join(' / ')})` : ''}`;
    case 'mirrored':
      return `mirrored from its tracker${d.state !== undefined ? `, in ${d.state}` : ''}${[d.title !== undefined ? 'title' : '', d.labels ? 'labels' : '', d.owner !== undefined ? 'owner' : '', d.askerId !== undefined ? 'asker' : '', d.bodyId ? 'body' : ''].filter(Boolean).map((x, i) => `${i ? ',' : ';'} ${x}`).join('')}`;
    case 'tracked':
      return `changed ${d.changes.map((c) => c.field).join(', ') || 'it'} in its tracker`;
    case 'restated':
      return d.from === d.to ? `restated: ${d.to} is now ${d.class}, as its kind changed` : `restated ${d.from} → ${d.to}, as its kind moved onto another lifecycle`;
    case 'relabeled':
      return relabeledText(d.labels);
    case 'graded':
      return `done, now ${d.grade}, by its proof`;
    case 'held':
      return 'held';
    case 'released':
      return d.how ? RELEASED[d.how] : 'released';
    case 'watched':
      return 'watched it';
    case 'unwatched':
      return 'stopped watching it';
    case 'noted':
      return `${d.to ? (d.to === NEXT_ROUND ? 'wrote to its next run' : `wrote to run ${d.to}`) : 'noted'}: ${line(d.text)}${d.from ? ` (from ${d.from})` : ''}`;
    case 'run-started':
      return `started run ${d.run} on ${d.runtime}, round ${d.round}${d.stage ? `, ${d.stage}` : ''}`;
    case 'run-stepped':
      return `run ${d.run}: ${d.step} ${d.status}`;
    case 'run-ended':
      return `run ${d.run} ended ${d.outcome}${d.summary ? `: ${line(d.summary)}` : ''}`;
    case 'run-acted':
      return `${ACTED[d.act]} run ${d.run}`;
    case 'attested':
      return `attested ${d.points > 0 ? '+' : ''}${d.points} points: ${d.note.split('\n')[0]!.slice(0, 160)}`;
    case 'measured':
      return `measured ${d.value}${d.from ? ` from ${d.from}` : ''}${d.note ? `: ${d.note.split('\n')[0]!.slice(0, 160)}` : ''}`;
    case 'attached':
      return `attached ${d.name}`;
    case 'placed':
      return d.rank === null ? 'left its place' : 'placed';
    case 'linked':
      return `linked ${d.rel}`;
    case 'unlinked':
      return `unlinked ${d.rel}`;
    case 'claimed':
      return `${d.back ? 'took back its claim as its run beat again; ' : ''}${claimText(d.until, renewals, clockOf)}`;
    case 'renewed':
      return `renewed the claim until ${clockOf(d.until)}`;
    case 'ran':
      return `ran: ${d.run.summary.split('\n')[0]!.slice(0, 160)}`;
    case 'erased':
      return `erased: ${d.reason.split('\n')[0]!.slice(0, 160)}`;
    case 'assigned':
      return d.owner ? 'assigned an owner' : 'left it with no owner';
    case 'delegated':
      return d.to ? (d.to.agentId ? 'delegated it to one agent' : "delegated it to the owner's agents") : 'took the delegation back';
    case 'scoped':
      return d.scope ? `put it in scope ${d.scope}` : "put it back in its workspace's scope";
    case 'timed':
      return d.hours ? `logged ${d.hours} h for ${d.day}${d.note ? `: ${line(d.note)}` : ''}` : `took back the time logged for ${d.day}`;
    case 'against':
      return `proposed against the plan as it stood for ${Object.keys(d.items).length} item${Object.keys(d.items).length === 1 ? '' : 's'}`;
  }
}

/** Each standing delegation by id, as an event names it: `delegations/3 from ada@example.com`. */
