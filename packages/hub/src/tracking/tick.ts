/**
 * Ticking a criterion of an item's Done when (VAN-0007): an event that
 * names its words and what met it, a commit, a check, or a note. Anyone
 * who writes the item's workspace ticks one, a person on the page or an
 * agent with an item action; a tick approves nothing. `open` takes a tick
 * back, with a note that says why.
 */
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { criteriaOf, criterionText, EVIDENCE_MAX, evidenceText, type Criterion, type TickEvidence } from './criteria.ts';
import { membersOf, namedBy } from './gate.ts';
import { bodyOf } from './read.ts';
import { NOTE_MAX, type ItemState } from './state.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';

export interface TickInput {
  /** Its place in the list, from 1, or its words. */
  readonly criterion: number | string;
  readonly commit?: string | undefined;
  readonly check?: string | undefined;
  readonly note?: string | undefined;
  /** Take the tick back; the note says why. */
  readonly open?: boolean | undefined;
}

/** A commit as evidence: its SHA, or `<repository>@<sha>`. */
const COMMIT = /^(\S+@)?[0-9a-f]{7,40}$/i;

function evidenceOf(input: TickInput): TickEvidence {
  const given = (['commit', 'check', 'note'] as const).filter((k) => input[k]?.trim());
  if (given.length !== 1) throw badRequest('a tick names one piece of evidence: commit (a SHA, or repository@sha), check (the check that showed it, a name or a link), or note (how it was met)');
  const kind = given[0]!;
  const value = input[kind]!.trim();
  if (value.length > EVIDENCE_MAX) throw badRequest(`evidence is at most ${EVIDENCE_MAX} characters; attach a longer account as a file and name it in a note`);
  if (kind === 'commit' && !COMMIT.test(value)) throw badRequest(`commit ${value} is not a SHA; give it as the SHA, or repository@sha`);
  return kind === 'commit' ? { commit: value } : kind === 'check' ? { check: value } : { note: value };
}

/** The criterion a tick names, by its place or its words. */
function named(list: readonly Criterion[], key: string, which: number | string): Criterion {
  if (!list.length) throw new HttpError(409, `${key} has no Done when list; its criteria are the bullets under a "## Done when" heading in its body`);
  const c = typeof which === 'number' ? list[which - 1] : list.find((x) => x.text === criterionText(which));
  if (!c) throw badRequest(`${key} has no criterion ${typeof which === 'number' ? which : `"${which}"`}; it has ${list.length}, read them with vantage_read ${key}#criteria`);
  return c;
}

const met = (list: readonly Criterion[]): string => {
  const n = list.filter((c) => c.tick).length;
  return n === list.length ? `all ${n} met` : `${n} of ${list.length} met`;
};

export async function tick(ctx: AppContext, p: Principal, ref: string, input: TickInput, key: string | undefined): Promise<WriteAnswer> {
  const again = await repeat(ctx, p, key);
  if (again) return again;
  const f = await findItem(ctx, p, ref);
  requireAuthor(f);
  const note = input.note?.trim();
  if (input.open && note && note.length > NOTE_MAX) throw badRequest(`a note is at most ${NOTE_MAX} characters; attach a longer text as a file`);
  const evidence = input.open ? undefined : evidenceOf(input);
  const body = await bodyOf(ctx, f.item);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  return commit({ ctx, p, key }, f.item.id, async (_tx, before) => {
    const s = before!;
    const c = named(criteriaOf(body, s.ticks), s.key, input.criterion);
    const answer = (events: Pending[], line: string) => ({ events, line, key: s.key, named: (x: ItemState) => namedBy(f.kind.definition, x, members) });
    if (!evidence) {
      if (!c.tick) return answer([], `unchanged: ${s.key} criterion ${c.n} is open`);
      const after = criteriaOf(body, s.ticks.filter((t) => t.text !== c.text));
      return answer([{ id: s.id, data: { type: 'unticked', text: c.text, ...(note ? { note } : {}) } }], `${s.key} criterion ${c.n} is open again: ${c.text}; ${met(after)}`);
    }
    if (c.tick && evidenceText(c.tick.evidence) === evidenceText(evidence)) return answer([], `unchanged: ${s.key} criterion ${c.n} is met by ${evidenceText(evidence)}`);
    const after = criteriaOf(body, [...s.ticks.filter((t) => t.text !== c.text), { text: c.text, evidence, at: '' }]);
    return answer([{ id: s.id, data: { type: 'ticked', text: c.text, evidence } }], `${s.key} criterion ${c.n} met (${evidenceText(evidence)}): ${c.text}; ${met(after)}`);
  });
}
