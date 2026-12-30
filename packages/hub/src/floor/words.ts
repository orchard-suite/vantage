/**
 * The Floor's words (VAN-5017): an agent's name on a card, an instant as a
 * dense line says it, money, how a run stands now, a run's address, and a
 * set of runs' spend. Pure, so the Floor card in the browser says the same.
 */
import { whenText } from '../day.ts';
import type { FloorRun } from './read.ts';

/** An agent as a card names it: its program word and its machine, "beacon · studio-mac". */
export const agentName = (a: Pick<FloorRun['agent'], 'name' | 'host'>): string => (a.host && !a.name.endsWith(` on ${a.host}`) ? `${a.name} · ${a.host}` : a.name);

/** An instant as a dense line says it: the time alone today, else its day and time; the zone is in the title. */
export function shortWhen(at: string): string {
  const w = whenText(at).replace(/ [A-Z]{2,5}$/, '');
  return /^today, /i.test(w) ? w.slice(7) : w;
}

/** A sum of money: dollars as $1.84, any other currency by its code. */
export const money = (amount: number, currency: string): string => (currency.toUpperCase() === 'USD' ? `$${amount.toFixed(2)}` : `${amount.toFixed(2)} ${currency.toUpperCase()}`);

/** The one word at the card's right: how the run stands now. */
export function runStatus(r: FloorRun, reader: string): { readonly text: string; readonly tone: 'ok' | 'wait' | 'quiet' } {
  if (r.state === 'working') {
    if (r.asks) return { text: r.asks.owner === reader ? 'waits on you' : 'waits on an answer', tone: 'wait' };
    if (r.waits) return { text: r.person.id === reader ? 'waits on you' : `waits on ${r.person.name}`, tone: 'wait' };
    if (r.resumed) return { text: 'resumed', tone: 'ok' };
    return { text: r.claimed ? 'working' : 'idle', tone: 'ok' };
  }
  if (r.state === 'stopped') return { text: STOP_WORD[r.stop?.how ?? 'stopped'], tone: 'quiet' };
  return { text: 'finished', tone: 'quiet' };
}

/** How a run that did not finish ended, in the words a person reads. */
export const STOP_WORD: Readonly<Record<NonNullable<FloorRun['stop']>['how'], string>> = { stopped: 'stopped', exited: 'closed', lost: 'not responding', lapsed: 'timed out', rested: 'ended its turn', restarted: 'cut off by a restart' };

/** Where a run stands, or how it ended, as one word to count runs by. */
export const ENDED_WORD: Readonly<Record<string, string>> = { working: 'Working', finished: 'Finished', released: 'Finished', stopped: 'Stopped', exited: 'Closed', lost: 'Not responding', lapsed: 'Timed out', rested: 'Ended its turn', restarted: 'Cut off by a restart' };

/** A run that holds work but waits on a person: its question, or its turn ended and its session sits at the prompt. */
export const waitsOnPerson = (r: Pick<FloorRun, 'state' | 'asks' | 'waits'>): boolean => r.state === 'working' && !!(r.asks || r.waits);

/** Whom a run waits on and since when, as a sentence goes on after its agent's name: "waits for you, since 2:32 PM CST". Nothing while it works. */
export function waitWords(r: Pick<FloorRun, 'state' | 'asks' | 'waits' | 'person'>, reader: string | undefined): string | undefined {
  if (!waitsOnPerson(r)) return undefined;
  const who = r.asks ? (r.asks.owner === reader ? 'you' : 'an answer') : r.person.id === reader ? 'you' : r.person.name;
  return `waits for ${who}${r.waits ? `, since ${whenText(r.waits).replace(/^today, /, '')}` : ''}`;
}

/** The address of a run's page. */
export const runHref = (id: string): string => `/runs/${encodeURIComponent(id)}`;

/** Spend summed by currency: "$13.24", or each currency's own when they differ. */
export function spendOf(runs: readonly Pick<FloorRun, 'spend'>[]): { amount: number; currency: string }[] {
  const by = new Map<string, number>();
  for (const r of runs) if (r.spend) by.set(r.spend.currency, (by.get(r.spend.currency) ?? 0) + r.spend.amount);
  return [...by].map(([currency, amount]) => ({ currency, amount }));
}

/** Where the day's runs live: At work now, on Orchestrate's Plans, a person's own or a space's (VAN-5059 point 4). */
export const buildersHref = (space?: string): string => `${space ? `/w/${encodeURIComponent(space)}/orchestrate` : '/orchestrate'}?tab=plans&at=now`;

/** Whether a run stopped on this reader with work still in its hands and nothing asked, so they write to it. */
export const repliesTo = (r: Pick<FloorRun, 'state' | 'waits' | 'asks' | 'person'>, reader: string): boolean => r.state === 'working' && !!r.waits && !r.asks && r.person.id === reader;

/** The longest message a person sends an agent: one line or two. */
export const STEER_MAX = 1_000;
