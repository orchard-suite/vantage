/**
 * The head of an item's page in its look (tracking/look.ts): a shipped
 * item's certificate, work under way as building or paused, and an item
 * on someone's word or dropped, each in words a person reads at a glance,
 * with the facts that back it. Every fact is one the card keeps; a planned
 * item has no hero, and its page keeps the track.
 */
import type { Card } from '../tracking/read.ts';
import { lookOf, type Look } from '../tracking/look.ts';
import type { EvidenceRow } from './work-evidence.ts';
import { dayText } from '../day.ts';
import { named } from './marks.ts';
import { workerSays } from './item-side.ts';
import { backSays } from './item-back.ts';
import { agentShort } from '../auth/agent-shown.ts';

export interface Hero {
  /** `word` is done on a person's word with no proof named: calm, since nothing is missing that was promised. */
  readonly look: Exclude<Look, 'planned'> | 'word';
  /** The look in a few words, over the head. */
  readonly eyebrow: string;
  readonly head: string;
  readonly line: string;
  /** Each fact as its number and what it counts. */
  readonly facts: readonly { readonly big: string; readonly small: string }[];
  /** How many commits it took. */
  readonly commits?: number;
  /** Its commits landed and no release carries every one yet: it ships when its release lands. */
  readonly ships?: true;
}

const plural = (n: number, one: string): string => `${n} ${one}${n === 1 ? '' : 's'}`;
const cap = (s: string): string => s.charAt(0).toUpperCase() + s.slice(1);
const NEAR: Readonly<Record<string, true>> = { today: true, yesterday: true };
const on = (day: string): string => (day in NEAR ? day : `on ${day}`);

/** What it took to get here: its Done when, its parts, and its commits. */
function factsOf(c: Card, evidence: readonly EvidenceRow[], parts: { readonly total: number; readonly done: number }, done: boolean): Hero['facts'] {
  const lines = c.criteria ?? [];
  const met = lines.filter((x) => x.tick).length;
  const shas = new Set(evidence.map((x) => x.sha)).size;
  const released = new Set(evidence.filter((x) => x.kind === 'release').map((x) => x.sha)).size;
  return [
    ...(lines.length ? [{ big: `${met} of ${lines.length}`, small: done && met === lines.length ? 'Done when met, each with proof' : 'Done when met' }] : []),
    ...(parts.total ? [{ big: `${parts.done} of ${parts.total}`, small: 'parts done' }] : []),
    ...(shas ? [{ big: plural(shas, 'commit'), small: released === shas ? 'landed, all released' : released ? `landed, ${released} released` : 'landed, not released yet' }] : []),
  ];
}

export function heroOf(c: Card, evidence: readonly EvidenceRow[], parts: { readonly total: number; readonly done: number }, me?: string, o: { readonly findsProof?: boolean; /** It asks a team for something: an answer ends it, and nobody owes proof of one. */ readonly request?: boolean } = {}): Hero | undefined {
  const look = lookOf({ class: c.class, grade: c.grade, live: !!c.working || c.holders.length > 0 });
  // The work a request became carries it, so nobody on the request is no pause.
  if (look === 'paused' && c.behind) return undefined;
  if (look === 'planned') return undefined;
  const day = dayText(c.since);
  const state = cap(c.stateText);
  const facts = factsOf(c, evidence, parts, c.class === 'done');
  if (look === 'certified') {
    const release = evidence.find((x) => x.kind === 'release');
    return { look, eyebrow: 'Certified complete', head: `${state}${c.grade ? ` and ${c.grade}` : ''}.`, line: `${release ? `Released in ${release.name}. ` : ''}${state} ${on(day)}.`, facts, commits: new Set(evidence.map((x) => x.sha)).size };
  }
  if (look === 'unproven' && !c.awaitsProof && o.request) return { look: 'word', eyebrow: 'Answered', head: `${state}.`, line: `${state} ${on(day)}.`, facts };
  // Named proof that has not landed stays amber; an item that named none is done on a word, said calmly (VAN-3207).
  if (look === 'unproven' && !c.awaitsProof) return { look: 'word', eyebrow: o.findsProof ? 'Done on your word' : "Done on someone's word", head: `${state}.`, line: o.findsProof ? 'It names no proof. Find it in your mail and Teams to certify it.' : 'It names no proof.', facts };
  if (look === 'unproven') {
    const shas = new Set(evidence.map((x) => x.sha));
    // With a part still open, a release alone does not prove it.
    const unreleased = parts.done >= parts.total && shas.size > 0 && new Set(evidence.filter((x) => x.kind === 'release').map((x) => x.sha)).size < shas.size;
    return { look, eyebrow: "Done on someone's word", head: `${state}, not proven yet.`, line: 'The proof it names has not certified it yet.', facts, ...(unreleased ? { ships: true as const } : {}) };
  }
  if (look === 'dropped') return { look, eyebrow: state, head: 'Not doing this.', line: `${state} ${on(day)}.`, facts: [] };
  const since = `${state} since ${day}.`;
  if (look === 'paused') return { look, eyebrow: 'Started, paused', head: c.waking ? 'Its agent is picking it up.' : c.back ? backSays(c.back) : c.resume ? `Paused. ${agentShort(c.resume.shown)} can pick it up again.` : 'Nobody is on it now.', line: since, facts };
  const by = c.working && workerSays(c.working, me);
  const people = c.holders.map((h) => (h === me ? 'you' : h));
  const who = by ? `${by} is on it.` : `${cap(people.join(' and '))} ${people.length > 1 || people[0] === 'you' ? 'are' : 'is'} on it.`;
  return { look, eyebrow: 'Building now', head: named(who), line: since, facts };
}
