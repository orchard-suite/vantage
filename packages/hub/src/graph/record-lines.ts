/**
 * What a decision record rests on, as lines of the one index (VAN-3221):
 * the lines its writer wrote, the lines of the standard it inherits, and
 * its person's own word, which the index counts and never repeats.
 */
import type { SupportLine } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { placedById, type RegistryRow } from '../decisions/repo.ts';
import { fieldsOfLine, holdLines, linesHeld, type Holder, type NewLine, type Slot } from './lines.ts';
import { findWebQuotes, settle } from './settle.ts';
import { versionsNow } from './source.ts';

const line = (claim: string, slot: Slot, about: string, of: Partial<NewLine>): NewLine => ({ claim, place: '', slot, about, ...of });
const rests = (claim: string, title: string, lines: readonly SupportLine[]): NewLine[] => lines.map((l) => line(claim, 'rests_on', title, fieldsOfLine(l)));

/** Checks the lines a write brings before its transaction opens: a source that is not there, or a quote it does not say, refuses the write. */
export async function checkRests(ctx: AppContext, p: Principal, registry: Pick<RegistryRow, 'workspace_id' | 'prefix'>, id: string | undefined, lines: readonly SupportLine[]): Promise<void> {
  if (!lines.length) return;
  await findWebQuotes(ctx, p.orgId, id, lines);
  const holder: Holder = { kind: 'record', id: id ?? '', orgId: p.orgId, workspaceId: registry.workspace_id };
  await settle(ctx, ctx.db, { holder, slots: ['rests_on'], registry: registry.prefix, writer: p }, rests(holder.id, '', lines));
}

/** Puts a record's lines in the index, in the transaction that writes it. */
export async function holdRecord(ctx: AppContext, tx: Db, p: Principal, id: string): Promise<void> {
  const row = await placedById(tx, p.orgId, id);
  if (!row) return;
  const holder: Holder = { kind: 'record', id, orgId: row.org_id, workspaceId: row.workspace_id };
  const written = await settle(ctx, tx, { holder, slots: ['rests_on'], registry: row.prefix, writer: p }, rests(id, row.title, row.rests_on));
  await holdLines(tx, holder, ['rests_on'], written);
  // A line it builds on is judged against the edition the record names, and again when its writer names a newer one. One it departs from holds nothing up.
  const inherited = row.inherits.filter((i) => i.stance !== 'departs').map((i) => line(id, 'inherits', row.title, { kind: 'inference', source_kind: 'record', source: i.line, written_as: `${i.scope}@${i.version}`, says: i.stance }));
  const judged = new Map((await linesHeld(tx, id, ['inherits'])).map((l) => [`${l.source} ${l.written_as} ${l.says}`, l.v]));
  const versions = await versionsNow(ctx, tx, p.orgId, inherited);
  await holdLines(tx, holder, ['inherits'], inherited.map((l, i) => ({ ...l, v: judged.get(`${l.source} ${l.written_as} ${l.says}`) ?? versions[i] ?? null })));
  // Who said it is in the record's decision makers; what they said is theirs to read (VAN-0030).
  await holdLines(tx, holder, ['said'], row.said.length ? [line(id, 'said', row.title, { leaf: 'observation', says: null })] : []);
}
