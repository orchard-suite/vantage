/**
 * A person's friction score as text (VAN-3196): `friction` answers the
 * numbers first, then a section for each measure by day
 * (`friction#cards`, `friction#questions`, `friction#steps`,
 * `friction#filed`, `friction#changes`, `friction#finders`, `friction#runs`,
 * `friction#releases`, `friction#points`). A person reads their own score (VAN-3088). A
 * reader of the Friction room gets the hub's score under it, as
 * `friction#hub`, which the caller hands in as text.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { sha256 } from '../crypto.ts';
import { NEEDS } from './cards.ts';
import { agentAsked, headlineOf, METRICS, RATE_DAYS, scoreOf, type Score } from './read.ts';
import { findersOf, type Finders } from './finders.ts';
import { actedShare, waitWords } from './lives.ts';
import { pointsLines } from './point-text.ts';

const sharePct = (x: number | null): string => (x === null ? 'too few to say' : `${Math.round(100 * x)}%`);


/** What each kind of step needed of the person, in the score's words. */
const STEP_NEED_WORDS: Readonly<Record<string, string>> = { body: 'your body, being there', 'sign-in': 'your own sign-in', secret: 'a secret only you hold', human: 'another person', act: 'an act the hub keeps for people', hands: 'hands (before ORC-2007)', unnamed: 'not named' };

export const FRICTION_ADDRESS = 'friction';

const NEED_WORDS = { ruling: 'a ruling', choice: 'a choice', step: 'a step only you can do', person: "a person's ask", unsorted: 'unsorted', gate: 'waits for your own move', upkeep: 'not yours to do' } as const;

/** What saw a step done, and what woke the look, in the text's words. */
const STEP_SIGHTS = { hub: "this hub's own pages", catalog: 'the catalog', connector: 'a connector', agent: 'the agent that asked, by trying it' } as const;
const STEP_WOKE = { event: 'a report that a thing changed', saved: 'a save on this hub', net: 'the clock, with no report', run: "a connector's own run", opened: 'its card being opened', asked: 'a press or a try', made: 'the card being made' } as const;

const rate = (n: number | null): string => (n === null ? 'not counted' : n.toFixed(1));
const share = (a: number, b: number): string => (b ? `${Math.round((100 * a) / b)}%` : 'none');

export function frictionText(s: Score, f: Finders | null): string {
  const h = headlineOf(s);
  const L: string[] = [`# Your friction score, the last ${s.days.length} days`, '', `Days run in ${s.zone}; today is ${s.today}. Rates are over the last ${RATE_DAYS} days.`, ''];
  L.push(
    h.cards ? `- Cards waiting on you: ${h.cards.real} truly need you, ${h.cards.gate} wait for your own move, ${h.cards.upkeep} are not yours to do${h.cards.unsorted ? `, ${h.cards.unsorted} are unsorted` : ''}.` : '- Cards waiting on you: not counted today yet.',
    `- Questions in chat per 100 messages you typed: ${rate(h.chatRate)}${h.chatRate === null ? ' (no turn has said how many it asked)' : ` (${h.told} messages said)`}.`,
    `- Questions agents asked on items per 100 messages you typed: ${rate(h.itemRate)} (${h.itemAsked} questions, ${h.typed} messages).`,
    `- Steps asked of you: ${h.steps}.`,
    `- Items filed today: ${h.filedToday}; this week ${h.filed}, ${share(h.sameDay, h.filed)} closed the day they were filed. Neither is better or worse.`,
    `- Changes your agents made that name an item or a feature: ${share(h.changes.named, h.changes.made)} of ${h.changes.made}.`,
    `- Runs: ${h.runs.finished} finished, ${h.runs.stopped} stopped, ${h.runs.sentBack} sent back, ${h.runs.restarted} restarted.`,
  );
  if (s.turned.length) {
    L.push('', '## Turned the wrong way', '');
    for (const t of s.turned) L.push(`- ${METRICS[t.metric].words}: ${t.before.toFixed(2)} a day before ${t.day}, ${t.after.toFixed(2)} after ${t.versions.join(', ')}.`);
  }
  L.push('', '## Cards', '', '| Day | ' + NEEDS.map((n) => NEED_WORDS[n]).join(' | ') + ' |', '|---|' + NEEDS.map(() => '---').join('|') + '|');
  for (const d of s.days) if (d.cards) L.push(`| ${d.day} | ${NEEDS.map((n) => d.cards![n]).join(' | ')} |`);
  if (s.kinds.length) {
    L.push('', 'By kind, the cards that wait now and those that ended in these days:', '', '| Kind | Asks | Waiting | Ended | You or your agents ended | Middle wait |', '|---|---|---|---|---|---|');
    for (const k of s.kinds) L.push(`| ${k.what} | ${NEED_WORDS[k.need]} | ${k.open} | ${k.ended} | ${sharePct(actedShare(k))} | ${waitWords(k.wait)} |`);
  }
  L.push('', '## Questions', '', '| Day | Typed | Chat asked | Turns that said | Agents on items | Ruling | Choice | Yours | Yes | Unsorted | Hub itself |', '|---|---|---|---|---|---|---|---|---|---|---|');
  for (const d of s.days) {
    const i = d.items;
    if (d.typed || agentAsked(i) || i.hub) L.push(`| ${d.day} | ${d.typed} | ${d.chat?.asked ?? 'none'} | ${d.chat?.told ?? 0} | ${agentAsked(i)} | ${i.ruling ?? 0} | ${i.choice ?? 0} | ${i.yours ?? 0} | ${i.yes ?? 0} | ${i.unsorted ?? 0} | ${i.hub ?? 0} |`);
  }
  L.push('', '## Steps by what they needed', '', 'A step is only for a presence (ORC-2007). Hands and not named are steps from before that rule, which may have been acts a machine could do.', '');
  const kinds = new Map<string, number>();
  for (const d of s.days) for (const [k, n] of Object.entries(d.steps)) kinds.set(k, (kinds.get(k) ?? 0) + n);
  L.push(...(kinds.size ? [...kinds].sort((a, b) => b[1] - a[1]).map(([k, n]) => `- ${STEP_NEED_WORDS[k] ?? k}: ${n}`) : ['None.']));
  const ended = (how: string): number => s.days.reduce((n, d) => n + (d.stepsEnded[how] ?? 0), 0);
  L.push('', `How they ended: the hub found ${ended('found')} done, the agent that asked tried ${ended('tried')} and saw them done, you said you did ${ended('did')}, you ended ${ended('not-needed')} as not needed, you said why you cannot for ${ended('cannot')}, and ${ended('withdrawn')} were taken back by who asked.`);
  const seen = new Map<string, number>();
  for (const d of s.days) for (const [k, n] of Object.entries(d.stepsSeen)) seen.set(k, (seen.get(k) ?? 0) + n);
  const by = (at: 0 | 1, words: Readonly<Record<string, string>>): string =>
    Object.entries(words)
      .map(([k, w]) => [w, [...seen].filter(([part]) => part.split('/')[at] === k).reduce((n, [, x]) => n + x, 0)] as const)
      .filter(([, n]) => n)
      .map(([w, n]) => `${w} ${n}`)
      .join(', ');
  if (seen.size) L.push('', `Seen done with nobody's word, by what saw it: ${by(0, STEP_SIGHTS)}. By what woke the look: ${by(1, STEP_WOKE)}.`);
  L.push('', '## Filed', '', '| Day | Filed | Closed the same day | Share |', '|---|---|---|---|');
  for (const d of s.days) if (d.filed) L.push(`| ${d.day} | ${d.filed} | ${d.sameDay} | ${share(d.sameDay, d.filed)} |`);
  L.push('', '## Changes', '', '| Day | Made | Named an item or a feature | Share |', '|---|---|---|---|');
  for (const d of s.days) if (d.changes.made) L.push(`| ${d.day} | ${d.changes.made} | ${d.changes.named} | ${share(d.changes.named, d.changes.made)} |`);
  L.push('', '## Finders', '');
  if (!f) L.push('Not counted: the hub could not read the finders.');
  else if (!f.length) L.push('None.');
  else {
    L.push('| Finder | Made | Acted | Dismissed | Ignored | Off |', '|---|---|---|---|---|---|');
    for (const x of f) L.push(`| ${x.about} | ${x.made} | ${x.acted} | ${x.dismissed} | ${x.ignored} | ${x.off ? x.off.reason : 'no'} |`);
  }
  L.push('', '## Runs', '', '| Day | Finished | Stopped | Sent back | Restarted |', '|---|---|---|---|---|');
  for (const d of s.days) {
    const r = d.runs;
    if (r.finished + r.stopped + r.sentBack + r.restarted) L.push(`| ${d.day} | ${r.finished} | ${r.stopped} | ${r.sentBack} | ${r.restarted} |`);
  }
  L.push('', '## Releases', '', 'Each release of the hub, and each change to the rules agents load from it.', '', ...(s.releases.length ? s.releases.map((r) => `- ${r.version} on ${r.day}`) : ['None kept in these days.']));
  return `${L.join('\n')}\n`;
}

export async function frictionThing(ctx: AppContext, p: Principal, hub?: string): Promise<{ address: string; version: string; text: string }> {
  const points = ['', '## Points', '', `Every named kind of friction (VAN-3196): yours today and how it moved, beside its target and its number when named. Read one at friction/points/<slug>; a write there adds one.`, '', ...(await pointsLines(ctx, p))];
  const text = `${frictionText(await scoreOf(ctx.dbRead, p.orgId, p.userId), await findersOf(ctx, p))}${points.join('\n')}\n${hub ? `\n${hub}` : ''}`;
  return { address: FRICTION_ADDRESS, version: (await sha256(text)).slice(0, 16), text };
}

export async function frictionOutline(ctx: AppContext, p: Principal, hub = false): Promise<string[]> {
  const s = await scoreOf(ctx.dbRead, p.orgId, p.userId);
  const h = headlineOf(s);
  return [
    `${FRICTION_ADDRESS}  your friction score, the last ${s.days.length} days: ${h.cards ? `${h.cards.real} cards truly need you, ${h.cards.gate} wait for your own move, ${h.cards.upkeep} not yours to do` : 'no cards counted today'}; vantage_read ${FRICTION_ADDRESS}#<section>`,
    ...(s.turned.length ? [`${FRICTION_ADDRESS}#turned-the-wrong-way  ${s.turned.length}`] : []),
    ...['cards', 'questions', 'steps', 'filed', 'changes', 'finders', 'runs', 'releases', 'points'].map((x) => `${FRICTION_ADDRESS}#${x}`),
    `${FRICTION_ADDRESS}/points  every friction point; ${FRICTION_ADDRESS}/points/<slug> reads one, and a write there adds one`,
    ...(hub ? [`${FRICTION_ADDRESS}#hub  the whole hub's score, what to tune first, and what the hub did by itself`] : []),
  ];
}
