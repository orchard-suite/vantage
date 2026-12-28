/**
 * An item event as the broker carries it (VAN-6002): proposals and
 * insights are items too, so one shape serves all three. It names the
 * item's scope, kind, state, and the people, teams, and agents it names,
 * and is a hint: a receiver reads the item again before it acts.
 */
import type { Actor, Named } from '../tracking/store.ts';
import type { EventData, ItemEvent, ItemState } from '../tracking/state.ts';
import type { SuiteAttributes } from './envelope.ts';
import type { OutboxEvent } from './outbox.ts';

/** Who made it, as the suite names an actor. */
export function actorName(a: Pick<Actor, 'kind' | 'userId' | 'agentId'>): string {
  if (a.kind === 'agent' && a.agentId) return `agent:${a.agentId}`;
  if (a.kind === 'app') return a.userId ?? 'app:unknown';
  if (a.kind === 'system' || !a.userId) return 'system:hub';
  return `person:${a.userId}`;
}

export interface ItemEventInput {
  readonly actor: Actor;
  readonly data: EventData;
  readonly key: string | undefined;
  readonly under?: string | undefined;
  readonly proposal?: string | undefined;
}

/** The suite's fields for an item event: an agent acts for its person, or under a delegation; the hub moves an item on its proof. */
export function itemSuite(input: ItemEventInput, after: Pick<ItemState, 'key'>): SuiteAttributes {
  const a = input.actor;
  const hub = a.kind === 'system';
  const authority = input.under ? `delegation:${input.under}` : input.proposal ? `proposal:${input.proposal}` : hub ? (input.data.type === 'moved' ? 'proof' : 'system:hub') : a.kind === 'app' ? actorName(a) : `person:${a.userId}`;
  const cause = input.key ? `request:${input.key}` : input.proposal ? `proposal:${input.proposal}` : hub ? 'proof' : 'request';
  return { actor: actorName(a), authority, cause, effects: [after.key] };
}

/**
 * What a runtime needs to hear of its run (VAN-3065): the run an event is
 * about, a note's addressee, a person's act on a run that ended asking
 * for them, a question asked or answered (VAN-3137), and a wake that names
 * the session that waited (ORC-1021). The runtime reads
 * the item again for the rest.
 */
function runFields(d: EventData): Record<string, unknown> {
  switch (d.type) {
    case 'noted':
      return d.to ? { to: d.to } : {};
    case 'run-started':
      return { run: d.run, runtime: d.runtime, round: d.round };
    case 'run-stepped':
      return { run: d.run, step: d.step, status: d.status };
    case 'run-ended':
      return { run: d.run, outcome: d.outcome, ...(d.retry !== undefined ? { retry: d.retry } : {}) };
    case 'run-acted':
      return { run: d.run, act: d.act };
    case 'asked':
      return { question: d.id, ...(d.header ? { header: d.header } : {}), ...(d.choices ? { choices: d.choices } : {}), ...(d.multi ? { multi: true } : {}), ...(d.options ? { options: d.options } : {}), ...(d.run ? { run: d.run } : {}) };
    case 'answered':
      return { question: d.asked, ...(d.answer !== undefined ? { answer: d.answer } : {}), ...(d.picks ? { picks: d.picks } : {}), ...(d.text ? { text: d.text } : {}), ...(d.files ? { files: d.files } : {}) };
    case 'withdrawn':
    case 'reworded':
    case 'explain-asked':
    case 'explained':
      return { question: d.asked };
    // A report that a thing a step watches changed (VAN-3188): the run that waits tries what the step was for.
    case 'heard':
      return { question: d.asked, thing: d.thing };
    case 'unasked':
      return { rule: d.rule, ask: d.ask };
    case 'told':
      return { news: d.news, ...(d.quiet ? { quiet: true } : {}) };
    case 'woke':
      return { run: d.run, session: d.session ?? d.run, ...(d.seat ? { seat: d.seat } : {}), until: d.until };
    case 'claimed':
      return d.after ? { run: d.run, after: d.after } : {};
    // A person's stop puts a stop for the run on the broker, so its runtime ends it (VAN-3064).
    case 'released':
      return d.how === 'stopped' && d.run ? { run: d.run, stop: true, ...(d.note ? { why: d.note } : {}) } : {};
    default:
      return {};
  }
}

/** The broker's copy of one item event. */
export function itemOutboxEvent(input: ItemEventInput, event: ItemEvent, after: ItemState, named: readonly Named[], kind: string): OutboxEvent {
  const agents = [...new Set([after.claim?.agentId, after.delegate?.agentId, input.actor.agentId].filter((x): x is string => !!x))];
  return {
    id: event.id,
    type: `vantage.item.${event.data.type}`,
    subject: after.key,
    time: event.at,
    suite: itemSuite(input, after),
    data: {
      item: after.key,
      kind,
      scope: after.scope,
      state: after.state,
      class: after.class,
      position: event.position,
      owner: after.owner ? `${after.owner.kind}:${after.owner.id}` : null,
      named: named.map((n) => ({ who: `${n.kind}:${n.id}`, why: n.why })),
      agents: agents.map((x) => `agent:${x}`),
      ...(event.data.type === 'moved' ? { from: event.data.from, to: event.data.to, ...(event.data.options ? { options: event.data.options } : {}), ...(event.data.answer !== undefined ? { answer: event.data.answer } : {}) } : {}),
      ...runFields(event.data),
    },
  };
}
