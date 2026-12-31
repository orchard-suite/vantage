/**
 * The item page's side column: who answers for it and works it, its plan
 * (its state, its days, and each label the page says no other way), and
 * where it comes from. Its features and its domain are the rail's Feature
 * fact (VAN-3211), so they are not said again here.
 */
import { agentSays } from '../auth/agent-shown.ts';
import { askedLanes } from '../tracking/request-status.ts';
import { askedText } from '../tracking/asker-shape.ts';
import type { ItemModel, Prop, PropValue } from './item-model.ts';
import type { ItemPageModel } from './item-page.ts';
import { partDaysText, spanText } from '../tracking/dates.ts';
import { TARGET_WORDS } from '../tracking/targets.ts';
import { rollupText } from '../tracking/milestone.ts';
import { dueText } from '../tracking/due.ts';
import { moneyLine } from '../money/outcome.ts';
import { dayText, whenText } from '../day.ts';
import { keyedHtml } from './decisions-page.ts';
import { named } from './marks.ts';
import { trackerName } from '../tracking/mirrored.ts';
import { typeSaid } from '../tracking/kind-words.ts';
import { waitWords } from '../floor/words.ts';
import { AGENT_LABELS } from './insight-view.ts';
import { CONFIDENCE_LABELS } from '../tracking/goal-owner.ts';
import { carriedText } from '../tracking/plans.ts';

/** Who works it, inside a sentence: "Claude" for the reader's own agent, "Claude for Ada" for someone else's, or a person by their address. */
export const workerSays = (w: NonNullable<ItemPageModel['card']['working']>, me: string | undefined): string => (w.agent ? agentSays(w.agent, me !== undefined && w.by.endsWith(` for ${me}`)) : w.by);

const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
/** A scope the tree does not name, as a person says it: "program:shop" is "shop, a program". */
const scopeWords = (scope: string): string => scope.replace(/^([a-z-]+):(.+)$/, (_, kind: string, name: string) => `${name}, a ${kind}`);

/** What the page calls the item: its kind's name, but a tracker's copy says its type, as its list's name says nothing of it. */
export const kindSaid = (c: ItemPageModel['card']): string => (c.source?.live && typeof c.labels['type'] === 'string' && typeSaid(c.labels['type'])) || c.kindName;

/** The labels the rail's Feature fact says, in names. */
const SITED = new Set(['feature', 'domain']);

/** The side column's properties: who answers for it and works it, its plan, and where it comes from. */
export function sideOf(m: ItemPageModel): Pick<ItemModel['side'], 'who' | 'plan' | 'whence'> {
  const c = m.card;
  const halts = m.agents?.floor ? waitWords(m.agents.floor, m.reader) : undefined;
  const row = (label: string, value: PropValue): Prop => ({ label, value });
  const people = (who: readonly string[]): PropValue => (who.length ? { kind: 'people', who } : { kind: 'nobody' });
  const also = [...(c.holders.length === 1 && c.holders[0] === c.owner ? ['Working on it'] : []), ...(c.asker && c.asker === c.owner ? [c.trackerWords ? 'Reporter' : 'Asker'] : [])];
  const first = c.asker && c.asker !== c.owner ? row(c.trackerWords ? 'Reporter' : 'Asked by', { kind: 'people', who: [c.asker] }) : undefined;
  const who = [
    // Who asked comes before who has it to decide (VAN-5039).
    ...(first ? [first] : []),
    row(c.trackerWords ? 'Assignee' : c.filing?.routed ? 'Routed to' : 'Owner', c.owner ? { kind: 'people', who: [c.owner], ...(also.length ? { also } : {}) } : { kind: 'nobody' }),
    row('Working on it', people(c.holders)),
    // A run whose bridge beats works it now; one with no bridge holds it until its claim runs out (VAN-3080).
    ...(c.working ? [row('Working', c.working.agent ? { kind: 'agent', shown: c.working.agent, words: named(halts ?? (c.working.seen ? 'working now' : `until ${whenText(c.working.until)}`)) } : { kind: 'people', who: [c.working.by] })] : []),
    ...(c.talking ?? []).map((t) => row('In Sprout', { kind: 'sprout', words: `${t.by === m.me ? 'You' : t.by}, ${t.works === 'step' ? 'on this step' : 'working it'}, since ${whenText(t.since)}` })),
    ...(c.resume ? [row('Working', { kind: 'agent', shown: c.resume.shown, words: c.waking ? 'picking it up' : `paused, it can pick this up again until ${whenText(c.resume.until)}` })] : []),
    // The Delegation section says it whole where the page has one; the row is for an item with none.
    ...(c.delegated && !m.agents?.delegation ? [row('Given to agents', { kind: 'text', text: named(c.delegated) })] : []),
    // A customer's contact details, by the names their desk gives them, beside whom they reach.
    ...Object.entries(c.contacts ?? {}).map(([name, text]) => row(name, { kind: 'text', text })),
    ...(c.lane ? [row('Asker group', { kind: 'text', text: c.lane })] : []),
    ...(c.targets ?? []).map((t) => row(cap(TARGET_WORDS[t.what]), { kind: 'text', text: t.text, ...(t.late && t.state === 'missed' ? { bad: 'Late' } : {}) })),
    ...(c.askers ? [row('Also asked', { kind: 'people', who: c.askers })] : []),
    ...(c.askedBy ? [row(askedText(c.askedBy.who.length + c.askedBy.more), { kind: 'people', who: c.askedBy.who, also: [askedLanes(c.askedBy)] })] : []),
    ...(c.watchers.length ? [row('Watching', { kind: 'faces', who: c.watchers })] : []),
  ];
  // A label the reader sets from the page is said there, with its control.
  const set = new Set((m.choices ?? []).map((l) => l.name));
  // A goal's Goal section says its owner's confidence, with its day.
  const shown = Object.entries(c.labels).filter(([k]) => !(m.placed && SITED.has(k)) && !(c.due && k === 'due') && !(m.insight && AGENT_LABELS.has(k)) && !(c.goal && (CONFIDENCE_LABELS as readonly string[]).includes(k)) && !set.has(k));
  const keyed = (text: string): PropValue => ({ kind: 'keyed', html: keyedHtml(text, m.keys) });
  const plan = [
    row('State', { kind: 'state', cls: c.class, text: c.stateText, since: dayText(c.since) }),
    ...(c.due ? [row('Due', { kind: 'text', text: dueText(c.due), ...(c.due.overdue ? { bad: 'Overdue' } : {}) })] : []),
    ...shown.map(([k, v]) => row(cap(k), keyed(k === 'type' ? typeSaid(String(v)) : String(v)))),
    // Work a sprint's cadence moved on unfinished says how often (VAN-3211, Carried work).
    ...(c.inPlan?.carried ? [row('Carried', { kind: 'text', text: cap(`${carriedText(c.inPlan.carried)}, unfinished when its sprint ended`) })] : []),
    ...(c.span ? [row('Dates', { kind: 'text', text: spanText(c.span) })] : []),
    ...(c.partDays ? [row('Parts', { kind: 'text', text: partDaysText(c.partDays) })] : []),
    ...(c.milestone ? [row('Milestone', { kind: 'text', text: rollupText(c.milestone) })] : []),
    ...(c.exposure ? [row('Risk', { kind: 'text', text: c.exposure })] : []),
    // A milestone's forecast has no outlook yet: its line stays here.
    ...(c.forecast && !c.outlook ? [row('Forecast', keyed(c.forecast))] : []),
    ...(c.money ? [row('Budget', { kind: 'text', text: moneyLine(c.money), ...(c.money.over ? { bad: 'Over budget' } : {}) })] : []),
    ...(c.proof ? [row('Shipped in', keyed(c.proof))] : []),
  ];
  const whence = [
    ...(c.scope ? [row('Area', { kind: 'text', text: m.scopeText ?? scopeWords(c.scope) })] : []),
    ...(c.unreadable ? [row('Cannot read', { kind: 'text', text: c.unreadable.join('; ') })] : []),
    // A mirrored item says where it is kept and where to change it, while its workspace mirrors (VAN-3076).
    ...(c.mirrored && c.source
      ? [row('Source', { kind: 'code', before: trackerName(c.source.tracker), text: c.source.ticket }), row('Read only in Vantage', { kind: 'text', text: 'Yes' }), row('Edit at', { kind: 'link', href: c.mirrored.editAt, text: `Change it in ${trackerName(c.source.tracker)}` })]
      : c.ref ? [row('Their ID', { kind: 'code', text: c.ref })] : []),
    ...(c.revision ? [row('Version', { kind: 'code', text: c.revision })] : []),
    ...(m.lifecycleUrl || m.flowUrl ? [] : [row('Steps', { kind: 'text', text: 'Standard' })]),
  ];
  return { who, plan, whence };
}
