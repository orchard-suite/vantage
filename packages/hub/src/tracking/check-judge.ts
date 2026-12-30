/**
 * Items at the check when proof took it over (VAN-3135). Where a space
 * checks built work by proof, an item that waits at the check is judged by
 * the new rule: one whose every line is ticked passes as soon as its proof
 * says so, and one with a line short of evidence, or with no Done when to
 * prove, goes back to be built,
 * into its agent's queue, with a note that names those lines. A line that
 * waits on a person keeps it at the check. The worker runs this as it
 * starts, so the release that brought the rule judges what the release
 * before left waiting; an item already judged is never moved twice.
 */
import type { AppContext } from '../context.ts';
import { maybe, type Db } from '../db/db.ts';
import { criteriaOf } from './criteria.ts';
import { itemTransaction, lockItems } from './feed.ts';
import { membersOf, namedBy } from './gate.ts';
import { classOf, type KindRow } from './kinds.ts';
import { checkMoveFrom } from './proof-check.ts';
import { levelOf } from './steps.ts';
import { stepsFor } from './lanes.ts';
import { append, HUB, stateById } from './store.ts';
import { rework, tellReworked } from './worked.ts';
import type { Appended } from './notify-items.ts';

/** What judging the check did: items passed, and items sent back to be built. */
export interface Judged {
  readonly passed: number;
  readonly back: number;
}

/** The lines of a Done when that lack evidence and wait on no person, as `n. words`; undefined for a body with no Done when, which proof can never pass. */
export function lacking(body: string, ticks: Parameters<typeof criteriaOf>[1]): string[] | undefined {
  const list = criteriaOf(body, ticks);
  if (!list.length) return undefined;
  return list.filter((c) => !c.tick).map((c) => `${c.n}. ${c.text}`);
}

/** The note an item sent back from the check carries: the lines that lack evidence, or that it has none. */
const backNote = (short: readonly string[] | undefined): string =>
  short
    ? `Proof checks built work here now (VAN-3135), and ${short.length === 1 ? 'this line lacks' : 'these lines lack'} evidence: ${short.join('; ')}. Tick each with its evidence, then ask for the check again.`
    : 'Proof checks built work here now (VAN-3135), and it has no Done when to prove. Write what done looks like under ## Done when, tick each line with its evidence, then ask for the check again.';

/** The ids of the items that wait at a check whose space checks by proof. */
async function waiting(db: Db): Promise<{ id: string; orgId: string; kind: KindRow }[]> {
  const kinds = await db.query<KindRow>("select * from item_kinds where definition->'moves' @> '[{\"step\":\"check\"}]'::jsonb");
  const out: { id: string; orgId: string; kind: KindRow }[] = [];
  for (const k of kinds) {
    const states = [...new Set(k.definition.moves.filter((m) => m.step === 'check').map((m) => m.from))];
    const rows = await db.query<{ id: string; workspace_id: string }>("select id, workspace_id from items where kind_id = $1 and state = any($2::text[])", [k.id, states]);
    const levels = await stepsFor(db, rows.map((r) => ({ id: r.id, workspaceId: r.workspace_id })));
    for (const r of rows) if (levelOf('check', k.definition.steps, levels.get(r.id)) === 'proof') out.push({ id: r.id, orgId: k.org_id, kind: k });
  }
  return out;
}

/** Judges every item at a check that proof now makes. */
export async function judgeChecks(ctx: AppContext): Promise<Judged> {
  let passed = 0;
  let back = 0;
  for (const w of await waiting(ctx.db)) {
    const told: Appended[] = [];
    const how = await itemTransaction(ctx.db, async (tx) => {
      await lockItems(tx, [w.id]);
      // Its proof first: a fully ticked item whose commits are green passes here.
      if ((await rework(tx, w.orgId, [w.id], told)).length) return 'passed' as const;
      const s = await stateById(tx, w.id, true);
      const def = w.kind.definition;
      const check = s && checkMoveFrom(def, s.state);
      if (!s || !check) return undefined;
      const body = s.bodyId ? ((await maybe<{ text: string }>(tx, 'select text from item_bodies where id = $1', [s.bodyId]))?.text ?? '') : '';
      const short = lacking(body, s.ticks);
      // Every line is ticked, or waits on a person: it stays for its proof or its person.
      if (short && !short.length) return undefined;
      const to = def.moves.find((m) => m.from === s.state && m.to !== check.to && classOf(def, m.to) === 'in-progress')?.to;
      if (!to) return undefined;
      const note = backNote(short);
      const data = { type: 'moved', from: s.state, to, class: classOf(def, to)!, note } as const;
      const members = await membersOf(tx, w.orgId, def);
      const after = await append(tx, { orgId: w.orgId, itemId: s.id, before: s, data, actor: HUB, key: undefined, answer: `${s.key} moved ${s.state} → ${to}: lines lack evidence`, named: (x) => namedBy(def, x, members) });
      told.push({ before: s, after, data, actor: HUB });
      return 'back' as const;
    });
    await tellReworked(ctx, told);
    if (how === 'passed') passed++;
    if (how === 'back') back++;
  }
  ctx.log.info('tracking.checks-judged', { passed, back });
  return { passed, back };
}
