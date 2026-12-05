/** The small marks every list shares (VAN-5010): a work item's ring, a record's seal, and an agent's face. */
import type { Row } from '../tracking/read.ts';
import { escapeHtml } from './html.ts';
import { agentFace as grammarAgentFace } from './grammar.ts';
import { familyFor, initials } from './people-faces.ts';
import { nameOf } from './people.ts';
import { namesIn } from '../auth/address.ts';
import { calendarDay, shortDay } from '../day.ts';

/** The status ring every list draws: a state's class, or a proposed record. */
export function ring(cls: Row['class'] | 'proposed'): string {
  return `<span class="ring ${cls}" aria-hidden="true"></span>`;
}

/** A record's seal: a diamond, so a decision never reads as a work item's ring. */
export function seal(status: 'proposed' | 'accepted' | 'superseded' | 'deprecated' | 'declined'): string {
  return `<span class="seal ${status}" aria-hidden="true"></span>`;
}

/** An agent's face wherever a row shows who works (VAN-5017): the grammar's square face with its two letters, a dot while it works. */
export function agentFace(label: string, live: boolean): string {
  return grammarAgentFace(label, live, 'sm');
}

/** A person's face alone, in a row, their name on hover. */
export function face(raw: string): string {
  const name = nameOf(raw);
  return `<span class="avatar fam-${familyFor(name)}" title="${escapeHtml(name)}" role="img" aria-label="${escapeHtml(name)}"><span aria-hidden="true">${escapeHtml(initials(name))}</span></span>`;
}

/** A person in a rail: their face and the name they go by, the address on hover. */
export function person(raw: string): string {
  const name = nameOf(raw);
  return `<span class="rl-who" title="${escapeHtml(raw)}"><span class="avatar fam-${familyFor(name)}" aria-hidden="true">${escapeHtml(initials(name))}</span><span>${escapeHtml(name)}</span></span>`;
}

/** An agent's label without whom it works for: the reader is the one it works for, so "vantage on a laptop for user@example.com" reads "vantage on a laptop". */
export const forWhom = (text: string): string => text.replace(/ for [^\s@]+@[^\s,.:;]+(\.[^\s,.:;]+)*/g, '');

/** Each address in a sentence as the name its person goes by, the way a rail shows them: "by user@example.com" reads "by Avery Example". */
export const named = (text: string): string => namesIn(text, nameOf);

/** A clock time "18:02" as a person says it, "6:02 PM". */
function twelve(clock: string): string {
  const [h, min] = clock.split(':').map(Number);
  return `${h! % 12 || 12}:${String(min).padStart(2, '0')} ${h! < 12 ? 'AM' : 'PM'}`;
}

/** Every "2026-11-30 18:29 CST" in a sentence as "Today, 6:29 PM CST". */
export const spoken = (text: string): string =>
  text.replace(/(\d{4}-\d\d-\d\d) (\d\d:\d\d)( [A-Z]{2,5})?/g, (_, day: string, clock: string, zone: string | undefined, at: number) => {
    const said = shortDay(day);
    // Mid-sentence, "until today", not "until Today".
    return `${at > 0 && /^(Today|Yesterday|Tomorrow)$/.test(said) ? said.toLowerCase() : said}, ${twelve(clock)}${zone ?? ''}`;
  });

/** One line of an item's history, "2026-11-30 18:02 CST who: what", as its time and its words. */
export function historyLine(line: string): { readonly at: string; readonly text: string } {
  const m = /^(\d{4}-\d\d-\d\d \d\d:\d\d(?: [A-Z]{2,5})?) (.*)$/s.exec(line);
  const words = (t: string): string => named(spoken(forWhom(t))).replace(/\b(part-of|waits-on|came-from)\b/g, (r) => r.replace('-', ' '));
  if (!m) return { at: '', text: words(line) };
  const [day, clock, zone] = m[1]!.split(' ');
  return { at: `${calendarDay(day!)}, ${twelve(clock!)}${zone ? ` ${zone}` : ''}`, text: words(m[2]!) };
}

/** A notice's title split at the key it is about: "vantage on a laptop gave you SHOP-4: Ship the cart" is the outcome "Ship the cart", said by "vantage on a laptop gave you", about SHOP-4. A title with no key keeps its words as the outcome. */
export function noticeParts(title: string): { readonly outcome: string; readonly said: string; readonly key: string } {
  const m = /^(.*?)\b([A-Z][A-Z0-9]{1,11}-\d+):\s+(.+)$/s.exec(title);
  if (!m) return { outcome: title, said: '', key: '' };
  // "SHOP-4: a run stopped: Ship the cart" names the event before the outcome; the event joins who said it.
  const event = /^([a-z][^:]*):\s+(.+)$/s.exec(m[3]!);
  return event ? { outcome: event[2]!, said: [m[1]!.trim(), event[1]!].filter(Boolean).join(' · '), key: m[2]! } : { outcome: m[3]!, said: m[1]!.trim(), key: m[2]! };
}
