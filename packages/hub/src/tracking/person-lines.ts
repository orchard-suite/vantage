/**
 * The pass that retires the person line (VAN-3138). A line of an open
 * item's Done when that waited on a person's tick becomes a question to
 * that person, in its own words: the one it named, or whoever the item
 * asks. It leaves the Done when, so every line left is met by proof. The
 * hub runs it with its migrations; an item with no such line is never
 * touched, so a second run changes nothing.
 */
import type { Db } from '../db/db.ts';
import { personByAddress } from '../auth/people.ts';
import { criteriaOf, personLine, withoutCriterion } from './criteria.ts';
import { lockItems, itemTransaction } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { kindById } from './kinds.ts';
import { askedOf, hubAsksOf } from './questions.ts';
import type { ItemState, Owner } from './state.ts';
import { append, HUB, stateById } from './store.ts';
import { saveBody } from './write.ts';

/** Asks each open person line of the item as a question and takes it out of the Done when. Answers how many it asked. */
async function retireIn(tx: Db, orgId: string, itemId: string): Promise<number> {
  await lockItems(tx, [itemId]);
  const s = await stateById(tx, itemId, true);
  if (!s?.bodyId || s.class === 'done' || s.class === 'parked') return 0;
  const body = (await tx.query<{ text: string }>('select text from item_bodies where id = $1', [s.bodyId]))[0]?.text ?? '';
  const lines = criteriaOf(body, s.ticks).filter((c) => !c.tick && personLine(c.text));
  const kind = lines.length ? await kindById(tx, s.kindId) : undefined;
  if (!kind) return 0;
  const def = kind.definition;
  const members = await membersOf(tx, orgId, def);
  const named = (x: ItemState) => namedBy(def, x, members);
  let state = s;
  const asked: number[] = [];
  for (const c of lines) {
    const line = personLine(c.text)!;
    const user = line.who ? await personByAddress(tx, orgId, line.who) : undefined;
    const to: Owner[] = user ? [{ kind: 'user', id: user }] : askedOf(def, state);
    // A line with nobody to ask stays where it is, met by proof like any other.
    if (!to.length) continue;
    // The hub has no view to recommend, so it says why and takes words (VAN-3147).
    state = await hubAsksOf(tx, orgId, state, to, line.words, named, PERSON_LINE);
    asked.push(c.n);
  }
  if (!asked.length) return 0;
  const next = [...asked].reverse().reduce((b, n) => withoutCriterion(b, n), body);
  await append(tx, { orgId, itemId, before: state, data: { type: 'changed', bodyId: await saveBody(tx, itemId, next) }, actor: HUB, key: undefined, answer: `${s.key}: its person lines are questions now`, named });
  return asked.length;
}

/** The shape of a question a person line becomes. */
const PERSON_LINE = { header: 'A step only you can settle', why: 'A line of its Done when waits on your word.', words: true } as const;

/** Retires every open person line on the hub. Answers how many lines became questions. */
export async function retirePersonLines(db: Db): Promise<number> {
  const rows = await db.query<{ id: string; org_id: string }>("select i.id, i.org_id from items i join item_bodies b on b.id = i.body_id where i.class not in ('done', 'parked') and b.text ~* '\\(person' order by i.org_id, i.number");
  let asked = 0;
  for (const r of rows) asked += await itemTransaction(db, (tx) => retireIn(tx, r.org_id, r.id));
  return asked;
}
