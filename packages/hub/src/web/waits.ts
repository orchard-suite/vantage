/**
 * What a page says, under its title, waits on its reader there (VAN-0014
 * point 10, VAN-5067): the first ask in a sentence a person back from a
 * month away reads at once, who asks it and on what, with the one act that
 * answers it; or, plainly, that nothing there waits on them. The List says
 * it for everything the reader holds, a space's Overview for that space,
 * and a record for itself. Pure, so the hub and the app read one sentence.
 */
import type { Asker, DeskRow } from '../desk/queue.ts';
import { deskHref } from './desk-model.ts';
import { named } from './marks.ts';

/** The line: `ask` when something waits on the reader, with its act; otherwise it says nothing does. */
export interface Waits {
  readonly ask: boolean;
  readonly text: string;
  readonly act?: { readonly label: string; readonly href: string };
}

/** Nothing on this page waits on the reader. */
export const NOTHING_WAITS: Waits = { ask: false, text: 'Nothing here waits on you.' };

const askerWord = (w: Asker): string => (w.kind === 'hub' ? 'Vantage' : w.kind === 'person' ? named(w.name) : w.name);

/** What the first ask wants, after who asks it. */
function wants(r: DeskRow): string {
  if (r.form === 'question' && r.asks) return `asks you: ${r.asks.replace(/\*\*/g, '').trim()}`;
  if (r.lane === 'approve') return 'asks for your approval';
  if (r.lane === 'decide') return 'asks you to decide';
  if (r.lane === 'do') return 'needs you to do a step';
  return 'needs you';
}

const sentence = (s: string): string => (/[.?!]$/.test(s) ? s : `${s}.`);

/** The line for the asks that wait on the reader, the first of them in words. */
export function waitsOf(asks: readonly DeskRow[]): Waits {
  const first = asks[0];
  if (!first) return NOTHING_WAITS;
  const on = first.key && first.key !== first.title ? `${first.title} (${first.key})` : first.title;
  const more = asks.length > 1 ? ` ${asks.length - 1} more ${asks.length === 2 ? 'waits' : 'wait'} in your Inbox.` : '';
  return {
    ask: true,
    text: `${asks.length === 1 ? 'One thing waits on you' : `${asks.length} things wait on you`}. ${askerWord(first.who)} ${sentence(wants(first))} It is about ${on}.${more}`,
    act: { label: first.form === 'question' ? 'Answer it' : 'Open it', href: deskHref('needs', first.id) },
  };
}
