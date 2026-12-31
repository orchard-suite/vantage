/**
 * A stale reference in an accepted record (VAN-3072): it cites a record a
 * later one superseded, its related names a record that was declined or
 * deprecated, it still uses a name a later record retired, or it cites a
 * record that changed in place after it was written (VAN-3087), which only
 * a reader can bring in line. Code can be
 * sure of each but a retired word of prose, so the hub makes that fix
 * itself and files the finding as news that ends at once (VAN-3195). A
 * word of prose is read by meaning by the hub's writing model on the
 * nightly run, which rewrites or keeps it, and its finding is news too;
 * only a hub with no writing model files it for a person.
 */
import { PROSE_WORD } from '../../text/retired-words.ts';
import type { Detector, Finding, Fix, StaleRef } from '../detector.ts';

const fixOf = (s: StaleRef): Fix | undefined => {
  // A record read against a changed one is brought in line by meaning, or holds as it is.
  if (s.why === 'changed') return undefined;
  // A word of prose is rewritten by meaning: what replaces it depends on the sentence.
  if (s.why === 'retired' && PROSE_WORD.test(s.cited)) return undefined;
  if (s.why === 'withdrawn') return { address: s.record, old: `  - ${s.cited}\n`, new: '', why: `Drop ${s.cited} from ${s.record}'s related.` };
  return { address: s.record, old: s.cited, new: s.use!, all: true, why: `Write ${s.use} where ${s.record} says ${s.cited}${s.by ? `, as ${s.by} decided` : ''}.` };
};

/** A name as the record writes it, in quotes unless it already is in quotes or code. */
const quoted = (name: string | undefined): string => (name && /^[`"]/.test(name) ? name : `"${name ?? ''}"`);

/** What it says, in plain words for a person: the title, and the one line under it. */
const wordsOf = (s: StaleRef): { title: string; lead: string } => {
  if (s.why === 'superseded') return { title: `${s.record} still points to ${s.cited}, which was replaced`, lead: `Point it to ${s.use}, or keep it if the mention is history.` };
  if (s.why === 'changed') return { title: `${s.record} may be out of date: ${s.cited} changed after it was written`, lead: `Read ${s.by} as it stands and bring ${s.record} in line with it. Set this aside if ${s.record} still holds.` };
  if (s.why === 'withdrawn') return { title: `${s.record} still lists ${s.cited} as related, though it no longer holds`, lead: `Take ${s.cited} off its related records, or keep it if the link is history.` };
  return { title: `${s.record} still says ${quoted(s.cited)}, a name dropped for ${quoted(s.use)}`, lead: `${s.by ? `${s.by} retired it. ` : ''}Rewrite each sentence with ${s.use} where it means the retired idea, or keep it if it means something else, quotes a person, or is history.` };
};

/** The finding for one stale reference. */
export function staleFinding(s: StaleRef): Finding {
  const fix = fixOf(s);
  return {
    subject: `${s.record} ${s.why === 'retired' ? 'says' : 'cites'} ${s.cited}${s.why === 'changed' ? ' as it was' : ''}`,
    scope: s.scope,
    ...wordsOf(s),
    severity: 'low',
    evidence: [{ line: `${s.record} ${s.where === 'related' ? 'names it in related' : `says it in its ${s.where}`}`, address: `${s.record}#${s.where === 'related' || s.where === 'title' ? 'L1-30' : s.where}` }, ...(s.by ? [{ line: s.why === 'changed' ? `${s.by} changed in place after ${s.record} was written` : `${s.by} ${s.why === 'superseded' ? `supersedes ${s.cited}` : `retires ${s.cited}`}`, address: s.by }] : [])],
    facts: { record: s.record, cited: s.cited, why: s.why, ...(s.use ? { use: s.use } : {}), ...(s.version ? { version: s.version } : {}) },
    ...(fix ? { fix, mend: { recordId: s.recordId, cited: s.cited, use: s.use, related: s.where === 'related' } } : s.why === 'retired' && s.use ? { read: { recordId: s.recordId, record: s.record, cited: s.cited, use: s.use, by: s.by } } : {}),
  };
}

export const staleReference: Detector = {
  id: 'stale-reference',
  about: 'a record points to something a newer record replaced',
  endsWhenGone: 'record',
  detect: (f) => f.stale.map(staleFinding),
};
