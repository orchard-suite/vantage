/** How a sentence names the people and agents it is about (VAN-5010): the name each address goes by, and an agent without whom it works for. */
import { nameOf } from './people.ts';
import { namesIn } from '../auth/address.ts';
import { shortDay } from '../day.ts';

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

/** A notice's title split at the key it is about: "vantage on a laptop gave you SHOP-4: Ship the cart" is the outcome "Ship the cart", said by "vantage on a laptop gave you", about SHOP-4. A title with no key keeps its words as the outcome. */
export function noticeParts(title: string): { readonly outcome: string; readonly said: string; readonly key: string } {
  const m = /^(.*?)\b([A-Z][A-Z0-9]{1,11}-\d+):\s+(.+)$/s.exec(title);
  if (!m) return { outcome: title, said: '', key: '' };
  // "SHOP-4: a run stopped: Ship the cart" names the event before the outcome; the event joins who said it.
  const event = /^([a-z][^:]*):\s+(.+)$/s.exec(m[3]!);
  return event ? { outcome: event[2]!, said: [m[1]!.trim(), event[1]!].filter(Boolean).join(' · '), key: m[2]! } : { outcome: m[3]!, said: m[1]!.trim(), key: m[2]! };
}
