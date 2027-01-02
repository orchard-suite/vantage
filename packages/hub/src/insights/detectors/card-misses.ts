/**
 * The writer of the most missed cards this week (VAN-0014 point 9). A miss
 * is a card its reader could not act on as written: an Explain press, a
 * question back, or an ask the hub refused. One finding names the agent,
 * the job, or the line of the hub's own with the most, so the fix goes to
 * how that writer asks and is never a guess. Its facts are the writer and
 * the count in steps, so it comes back only when the writer changes or
 * the count climbs a step.
 */
import type { Detector } from '../detector.ts';

/** How many misses a writer needs in the week before the count says anything. */
export const CARD_MISS_MIN = 2;

const step = (n: number): string => (n >= 10 ? '10 or more' : n >= 5 ? '5 to 9' : '2 to 4');
const count = (n: number, one: string, many: string): string => `${n} ${n === 1 ? one : many}`;

export const cardMisses: Detector = {
  id: 'card-misses',
  about: 'one writer wrote the most cards people could not act on this week',
  detect(f) {
    const top = f.cardMisses[0];
    if (!top || top.misses < CARD_MISS_MIN) return [];
    // The title says what kind of writer; the lead names it, since an agent's name is a place it runs, which a newcomer would not know.
    const who = top.writer.kind === 'hub' ? `Vantage's own question "${top.writer.name}"` : top.writer.kind === 'job' ? 'A scheduled job' : top.writer.kind === 'person' ? 'People' : 'An agent';
    const sorts = [
      ...(top.by.explain ? [count(top.by.explain, 'needed Explain', 'needed Explain')] : []),
      ...(top.by['question-back'] ? [count(top.by['question-back'], 'drew a question back', 'drew a question back')] : []),
      ...(top.by['refused-ask'] ? [count(top.by['refused-ask'], 'was refused as asked', 'were refused as asked')] : []),
      ...(top.by['cold-read'] ? [count(top.by['cold-read'], 'reached people in words they could not follow', 'reached people in words they could not follow')] : []),
      ...(top.by['cold-title'] ? [count(top.by['cold-title'], 'had a title a newcomer could not read', 'had titles a newcomer could not read')] : []),
    ].join(', ');
    return [
      {
        subject: 'cards:misses',
        scope: null,
        title: `${who} wrote the most questions people could not act on this week`,
        lead: `${top.writer.kind === 'agent' || top.writer.kind === 'job' ? `Written by ${top.writer.name}. ` : ''}${count(top.misses, 'card', 'cards')} missed${top.questions ? `, of ${count(top.questions, 'question', 'questions')} asked` : ''}: ${sorts}. Read those cards, then change how this writer asks.`,
        severity: top.misses >= 10 ? ('high' as const) : top.misses >= 5 ? ('medium' as const) : ('low' as const),
        evidence: top.items.length ? top.items.map((key) => ({ line: `a card on ${key} was missed`, address: key })) : [{ line: 'how a card is written for its reader', address: 'guide#writing-for-a-person' }],
        facts: { writer: `${top.writer.kind}:${top.writer.name}`, misses: step(top.misses) },
      },
    ];
  },
};
