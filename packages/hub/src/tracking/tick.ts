/**
 * Ticking a criterion of an item's Done when (VAN-0007): an event that
 * names its words and what met it, a commit, a check, a note, or a
 * picture attached to the item (VAN-3135). Anyone
 * who writes the item's workspace ticks one, a person on the page or an
 * agent with an item action; a tick approves nothing. `open` takes a tick
 * back, with a note that says why. A line marked `(person)` is the one
 * exception (VAN-3128): only the person it names, or the item's owner when
 * it names no one, ticks it or takes its tick back, and never an agent.
 * A job's run that ticks a line leaves an act on the item owner's Desk,
 * one per item per run, whose Undo opens the run's ticks again (VAN-3129).
 */
import type { AppContext } from '../context.ts';
import { isAgent, type Principal } from '../auth/principal.ts';
import { personByAddress } from '../auth/people.ts';
import type { Db } from '../db/db.ts';
import { HttpError, badRequest } from '../http.ts';
import { findItem, requireAuthor } from './access.ts';
import { criteriaOf, criterionText, EVIDENCE_MAX, evidenceText, lineHow, type Criterion, type TickEvidence } from './criteria.ts';
import { isOwner } from './owner.ts';
import { membersOf, namedBy } from './gate.ts';
import { bodyOf } from './read.ts';
import { NOTE_MAX, type ItemState } from './state.ts';
import { commit, repeat, type Pending, type WriteAnswer } from './write.ts';
import { tickedAct } from '../desk/acts.ts';

export interface TickInput {
  /** Its place in the list, from 1, or its words. */
  readonly criterion: number | string;
  readonly commit?: string | undefined;
  readonly check?: string | undefined;
  readonly note?: string | undefined;
  /** A picture attached to the item, by its name or id: the newest file of that name. A `(picture)` line takes only this. */
  readonly picture?: string | undefined;
  /** Take the tick back; the note says why. */
  readonly open?: boolean | undefined;
}

/** A commit as evidence: its SHA, or `<repository>@<sha>`. */
const COMMIT = /^(\S+@)?[0-9a-f]{7,40}$/i;

type Given = TickEvidence | { readonly pictureRef: string };

function evidenceOf(input: TickInput): Given {
  const given = (['commit', 'check', 'note', 'picture'] as const).filter((k) => input[k]?.trim());
  if (given.length !== 1) throw badRequest('a tick names one piece of evidence: commit (a SHA, or repository@sha), check (the check that showed it, a name or a link), note (how it was met), or picture (a picture attached to the item, by its name)');
  const kind = given[0]!;
  if (kind === 'picture') return { pictureRef: input.picture!.trim() };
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

/** Refuses a tick of a `(person)` line by anyone but its person (VAN-3128). */
async function mayTick(db: Db, p: Principal, s: ItemState, c: Criterion): Promise<void> {
  const how = lineHow(c.text);
  if (how.how !== 'person') return;
  const whose = how.who ? `${how.who}'s` : `the owner's`;
  if (isAgent(p)) throw new HttpError(403, `${s.key} criterion ${c.n} is a person line: only ${how.who ?? 'its owner'} ticks it, never an agent; ask them, and leave it open`);
  const mine = how.who ? (await personByAddress(db, p.orgId, how.who)) === p.userId : isOwner(s.owner, p);
  if (!mine) throw new HttpError(403, `${s.key} criterion ${c.n} is ${whose} to tick: ${c.text}`);
}

/** A picture on the item as evidence: the newest image file of that name, or the file of that id. */
async function pictureOf(db: Db, s: ItemState, ref: string): Promise<TickEvidence> {
  const f = (await db.query<{ id: string; name: string; content_type: string }>('select id, name, content_type from item_files where item_id = $1 and (id = $2 or name = $2) order by created_at desc limit 1', [s.id, ref]))[0];
  if (!f) throw badRequest(`${s.key} has no file ${ref}; attach the picture first, in the same call as the tick: [{"item": "${s.key}", "attach": {...}}, {"item": "${s.key}", "tick": {"criterion": 1, "picture": "<its name>"}}]`);
  if (!f.content_type.startsWith('image/')) throw badRequest(`${f.name} on ${s.key} is ${f.content_type}, not a picture; attach a PNG, JPEG, or WebP`);
  return { picture: f.id, name: f.name };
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
  const given = input.open ? undefined : evidenceOf(input);
  const body = await bodyOf(ctx, f.item);
  const members = await membersOf(ctx.db, p.orgId, f.kind.definition);
  const out = await commit({ ctx, p, key }, f.item.id, async (tx, before) => {
    const s = before!;
    const c = named(criteriaOf(body, s.ticks), s.key, input.criterion);
    await mayTick(tx, p, s, c);
    const evidence = given && ('pictureRef' in given ? await pictureOf(tx, s, given.pictureRef) : given);
    if (evidence && lineHow(c.text).how === 'picture' && !('picture' in evidence)) throw badRequest(`${s.key} criterion ${c.n} is a picture line: tick it with a picture of it attached to the item (picture), never ${evidenceText(evidence)}: ${c.text}`);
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
  if (given && out.status === 'done') await tickedAct(ctx, p, f.item);
  return out;
}
