/**
 * A stale reference in an accepted record (VAN-3072): it cites a record a
 * later one superseded, its related names a record that was declined or
 * deprecated, or it still uses a name a later record retired. Code can be
 * sure of each, so it is filed with its fix ready to accept, not as a
 * question; it ends by itself once the record no longer says it.
 */
import type { Detector, Finding, Fix, StaleRef } from '../detector.ts';

/** A retired word of prose, such as Desk or hand-out: what replaces it depends on the sentence, so it has no fix one swap can make. */
const PROSE_WORD = /^[A-Za-z][A-Za-z -]*$/;

const fixOf = (s: StaleRef): Fix | undefined => {
  if (s.why === 'retired' && PROSE_WORD.test(s.cited)) return undefined;
  if (s.why === 'withdrawn') return { address: s.record, old: `  - ${s.cited}\n`, new: '', why: `Drop ${s.cited} from ${s.record}'s related.` };
  return { address: s.record, old: s.cited, new: s.use!, all: true, why: `Write ${s.use} where ${s.record} says ${s.cited}${s.by ? `, as ${s.by} decided` : ''}.` };
};

/** What it says, in plain words for a person: the title, and the one line under it. */
const wordsOf = (s: StaleRef): { title: string; lead: string } => {
  if (s.why === 'superseded') return { title: `${s.record} still points to ${s.cited}, which ${s.by} replaced`, lead: `Point it to ${s.use}, or keep it if the mention is history.` };
  if (s.why === 'withdrawn') return { title: `${s.record} still lists ${s.cited} as related, which is no longer in force`, lead: `Take ${s.cited} off its related records, or keep it if the link is history.` };
  return { title: `${s.record} still says ${s.cited}, which ${s.by} retired`, lead: `Rewrite each sentence with ${s.use} where it means the retired idea, or keep it if it means something else, quotes a person, or is history.` };
};

/** The finding for one stale reference. */
export function staleFinding(s: StaleRef): Finding {
  const fix = fixOf(s);
  return {
    subject: `${s.record} ${s.why === 'retired' ? 'says' : 'cites'} ${s.cited}`,
    scope: s.scope,
    ...wordsOf(s),
    severity: 'low',
    evidence: [{ line: `${s.record} ${s.where === 'related' ? 'names it in related' : `says it in its ${s.where}`}`, address: `${s.record}#${s.where === 'related' || s.where === 'title' ? 'L1-30' : s.where}` }, ...(s.by ? [{ line: `${s.by} ${s.why === 'superseded' ? `supersedes ${s.cited}` : `retires ${s.cited}`}`, address: s.by }] : [])],
    facts: { record: s.record, cited: s.cited, why: s.why, ...(s.use ? { use: s.use } : {}) },
    ...(fix ? { fix } : {}),
  };
}

export const staleReference: Detector = {
  id: 'stale-reference',
  about: 'a record points to something a newer record replaced',
  endsWhenGone: 'record',
  detect: (f) => f.stale.map(staleFinding),
};
