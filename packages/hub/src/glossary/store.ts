/**
 * The term index (VAN-3099): the terms of every glossary page, written by
 * each save of the document that holds them, from the version it writes.
 * The page is the only source. A term that names a steward changes only by
 * that steward or a Platform admin; the save checks it against the terms it
 * replaces before it writes anything.
 */
import { stewardAddress, type GlossaryScope } from '@vantage/model';
import type { Db } from '../db/db.ts';
import type { Principal } from '../auth/principal.ts';
import { knownAs } from '../auth/people.ts';
import { forbidden } from '../http.ts';
import type { GlossaryFacts } from '../render/save-facts.ts';
import { overrides } from '../roles.ts';

/** One term as the index keeps it. */
export interface TermRow {
  readonly document_id: string;
  readonly view_id: string;
  readonly file: string | null;
  readonly scope_mode: GlossaryScope;
  readonly term_id: string;
  readonly name: string;
  readonly aliases: string[];
  readonly definition: string;
  readonly steward: string | null;
  readonly steward_address: string | null;
  readonly source: string | null;
  readonly status: string | null;
  readonly defined: boolean;
  readonly position: number;
}

/** What a reader sees of a term: everything but where the index keeps it. */
type Said = Pick<TermRow, 'name' | 'aliases' | 'definition' | 'steward' | 'source' | 'status'>;

const said = (t: Said): string => JSON.stringify([t.name, t.aliases, t.definition, t.steward, t.source, t.status]);

/** The rows a document's glossaries make, in page order. */
function rowsOf(documentId: string, glossaries: readonly GlossaryFacts[]): TermRow[] {
  return glossaries.flatMap((g) =>
    g.terms.map((t, position) => ({
      document_id: documentId,
      view_id: g.view,
      file: g.file ?? null,
      scope_mode: g.mode,
      term_id: t.id,
      name: t.name,
      aliases: [...t.aliases],
      definition: t.definition,
      steward: t.steward ?? null,
      steward_address: stewardAddress(t.steward) ?? null,
      source: t.source ?? null,
      status: t.status ?? null,
      defined: t.defined,
      position,
    })),
  );
}

/**
 * Refuses a save that changes or removes a stewarded term for anyone but
 * its steward or a Platform admin, naming each one. A save with no writer (the
 * hub's own) is not checked.
 */
export async function checkStewards(tx: Db, writer: Principal | undefined, documentId: string | undefined, glossaries: readonly GlossaryFacts[]): Promise<void> {
  if (!writer || overrides(writer) || documentId === undefined) return;
  const before = await tx.query<TermRow>('select * from glossary_terms where document_id = $1 and steward_address is not null', [documentId]);
  if (!before.length) return;
  const after = new Map(rowsOf(documentId, glossaries).map((r) => [`${r.view_id}\u0000${r.term_id}`, r]));
  const refused: string[] = [];
  for (const old of before) {
    const now = after.get(`${old.view_id}\u0000${old.term_id}`);
    if (now && said(now) === said(old)) continue;
    if (await knownAs(tx, writer.orgId, writer.userId, old.steward_address!)) continue;
    refused.push(`${old.name} (${now ? 'changed' : 'removed'}; its steward is ${old.steward_address})`);
  }
  if (refused.length) throw forbidden(`nothing was saved: only a term's steward or a Platform admin changes a stewarded term (VAN-3099): ${refused.join(', ')}. Leave these terms as they stand, or ask their steward`);
}

/** Writes a document's terms in place of the ones it held before. */
export async function indexGlossary(tx: Db, orgId: string, documentId: string, glossaries: readonly GlossaryFacts[]): Promise<number> {
  await tx.query('delete from glossary_terms where document_id = $1', [documentId]);
  const rows = rowsOf(documentId, glossaries);
  for (const r of rows) {
    await tx.query(
      `insert into glossary_terms (document_id, org_id, view_id, file, scope_mode, term_id, name, aliases, definition, steward, steward_address, source, status, defined, position)
       values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15) on conflict do nothing`,
      [r.document_id, orgId, r.view_id, r.file, r.scope_mode, r.term_id, r.name, r.aliases, r.definition, r.steward, r.steward_address, r.source, r.status, r.defined, r.position],
    );
  }
  return rows.length;
}
