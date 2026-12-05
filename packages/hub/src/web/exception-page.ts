/**
 * One exception to a standard (VAN-3020), as the app draws it: the line it
 * departs from, why, what stands in for the line while it holds, and when
 * it ends; beside it its term, who asked and who granted it, and what it
 * covers. Its steward renews it to a later day or ends it now, through the
 * same text write an agent sends.
 */
import { recordUrl } from '../decisions/read.ts';
import { calendarDay, dayOf } from '../day.ts';
import { bodyHtml } from './decisions-page.ts';
import type { Prose } from './desk-stage-model.ts';
import type { ExceptionModel } from './standard-data.ts';
import type { KeyRef, LineView, Tone } from './standard-page.ts';
import { WITHHELD } from '../standards/access.ts';
import { staleRules } from '../standards/exceptions.ts';

const DAY = 86_400_000;
const daysBetween = (a: string, b: string): number => Math.round((Date.parse(b) - Date.parse(a)) / DAY);

/** One fact beside the exception: a person, the record it bends, words, keys, or the rules it bends. */
export type ExceptionProp = { readonly label: string } & (
  | { readonly person: string | null }
  | { readonly key: KeyRef; readonly note?: string }
  | { readonly text: string }
  | { readonly keys: readonly string[] }
  | { readonly codes: readonly { readonly code: string; readonly stale: boolean }[] }
);

export interface ExceptionView {
  readonly title: string;
  readonly state: { readonly text: string; readonly tone: Tone };
  readonly sub: readonly string[];
  /** The line it departs from, when its record sets one; else only its record. */
  readonly line: LineView | null;
  readonly key: KeyRef;
  /** Why, as the asker wrote it; null when it is the scope's members' alone. */
  readonly why: Prose | null;
  readonly withheld?: string;
  readonly safeguard?: string;
  readonly ends?: { readonly day: string; readonly rest: string };
  /** The term as a bar from the day it was granted to its end, with today on it. */
  readonly term: { readonly none: string } | { readonly pct: number; readonly label: string; readonly from: string; readonly to: string; readonly note: string };
  readonly props: readonly ExceptionProp[];
  /** What happened to it, oldest first: who did it (null for nobody, absent for no one to name) and what. */
  readonly activity: readonly { readonly who?: string | null; readonly text: string }[];
  /** The reader may renew or end it: the exception's text and version a write sends back, and the first day a renewal may pick. */
  readonly acts?: { readonly number: number; readonly text: string; readonly version: string; readonly min: string; readonly inForce: boolean };
}

/** Where it stands, in words: in force with its end, asked for, ended, revoked. */
export function exceptionState(m: Pick<ExceptionModel, 'e' | 'inForce'>): { text: string; tone: Tone } {
  const e = m.e;
  if (m.inForce) return { text: `In force, ends ${calendarDay(e.ends!)}`, tone: 'warn' };
  if (e.state === 'granted') return { text: `Past its end, ${calendarDay(e.ends!)}`, tone: '' };
  if (e.state === 'requested') return { text: 'Waiting for the area lead', tone: 'info' };
  if (e.state === 'incomplete') return { text: 'Incomplete, some details are missing', tone: '' };
  if (e.state === 'ended') return { text: `Ended ${e.ends ? calendarDay(e.ends) : ''}`.trim(), tone: '' };
  return { text: 'Revoked', tone: 'bad' };
}

function termOf(m: ExceptionModel, today: string): ExceptionView['term'] {
  const e = m.e;
  if (!e.ends) return { none: 'No end day yet.' };
  const from = e.granted_at ? dayOf(e.granted_at) : dayOf(e.asked_at);
  const total = Math.max(1, daysBetween(from, e.ends));
  const gone = Math.min(total, Math.max(0, daysBetween(from, today)));
  const left = daysBetween(today, e.ends);
  const days = (n: number): string => `${n} ${n === 1 ? 'day' : 'days'}`;
  const note = m.inForce ? `${days(left)} left.` : left < 0 ? `It ended ${days(-left)} ago.` : 'It is not in force.';
  return { pct: Math.round((gone / total) * 100), label: `${gone} of ${total} days gone`, from: `${e.granted_at ? 'Granted' : 'Asked'} ${calendarDay(from)}`, to: `Ends ${calendarDay(e.ends)}`, note };
}

/** The rules it bends, each a rule its line's checked_by lists; one the line dropped is marked, since it bends nowhere now. */
function rulesProp(m: ExceptionModel): ExceptionProp[] {
  const checked = m.position?.checked_by ?? [];
  if (!m.e.rules.length) return checked.length ? [{ label: 'Rules', text: 'Every rule that checks the line' }] : [];
  const stale = staleRules(m.e.rules, checked);
  return [{ label: 'Rules', codes: m.e.rules.map((r) => ({ code: r, stale: stale.includes(r) })) }];
}

export function exceptionView(m: ExceptionModel, today = dayOf()): ExceptionView {
  const e = m.e;
  const key: KeyRef = { ref: m.lineRef, ...(m.lineWorkspace ? { href: recordUrl(m.lineWorkspace, m.lineRef) } : {}) };
  const n = m.number !== undefined ? { n: m.number } : {};
  const line: LineView | null = m.position ? { ...n, binding: m.position.binding, line: m.position.line, marks: [{ key: key.ref, ...(key.href ? { href: key.href } : {}) }, { text: `Applies to ${m.position.binds.join(', ')}` }] } : null;
  return {
    title: m.position ? `An exception to: ${m.position.line.replace(/[.\s]+$/, '')}` : `An exception to ${m.lineRef}`,
    state: exceptionState(m),
    sub: [`Exception ${e.number}, covers ${m.scopeTitle}`, ...(m.number ? [`Exception to rule ${m.number}`] : [])],
    line,
    key,
    why: m.withheld ? null : { html: bodyHtml(`exc-${e.number}`, e.reason, new Map()) },
    ...(m.withheld ? { withheld: WITHHELD } : { safeguard: e.safeguard || 'None given.' }),
    ...(e.ends ? { ends: { day: calendarDay(e.ends), rest: m.number ? `, and rule ${m.number} applies again` : ', and the rule applies again' } } : {}),
    term: termOf(m, today),
    props: [
      { label: 'Asked by', person: e.asked_by ?? null },
      { label: 'Granted by', person: e.granted_by ?? null },
      { label: 'Rule', key, ...(m.number ? { note: `rule ${m.number}` } : {}) },
      { label: 'Covers', text: m.scopeTitle },
      ...(m.records.length ? [{ label: 'Records', keys: m.records }] : []),
      ...rulesProp(m),
      ...(e.things.length ? [{ label: 'Things', codes: e.things.map((t) => ({ code: t, stale: false })) }] : []),
    ],
    activity: [
      { who: e.asked_by ?? null, text: `asked for it, ${calendarDay(dayOf(e.asked_at))}` },
      ...(e.granted_at && e.granted_by ? [{ who: e.granted_by, text: `granted it until ${e.ends ? calendarDay(e.ends) : 'no end'}, ${calendarDay(dayOf(e.granted_at))}` }] : []),
      ...(e.closed_at ? [{ text: `${e.state === 'revoked' ? 'Revoked' : 'Ended'}, ${calendarDay(dayOf(e.closed_at))}` }] : []),
    ],
    ...(m.acts ? { acts: { number: e.number, text: m.acts.text, version: m.acts.version, min: e.ends && e.ends > today ? e.ends : today, inForce: m.inForce } } : {}),
  };
}
