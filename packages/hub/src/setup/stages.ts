/**
 * A kind's stages as setup (VAN-3179 point 8): a stage is unused when no
 * item entered it in the window and none stands in it now. Only a kind
 * that draws its own flow and is older than the window is read, so a new
 * kind or one that follows its base never shows. A parked stage is an
 * exit for the odd case, so a quiet one is no waste; a stage a binding
 * base keeps cannot go, so it is never offered.
 */
import type { KindDef } from '../tracking/kinds.ts';
import { flowHref } from '../web/flow-page.ts';
import { enteredSince } from '../models/stage-entries.ts';
import { baseOf } from './kind-diff.ts';
import type { SetupReader, Unused } from './readers.ts';

interface KindRow {
  readonly id: string;
  readonly address: string;
  readonly name: string;
  readonly definition: KindDef;
}

export const stagesReader: SetupReader = {
  what: 'stage',
  async unused(db, orgId, space, since) {
    const kinds = (await db.query<KindRow>('select id, address, name, definition from item_kinds where org_id = $1 and workspace_id = $2 and document_id is not null and created_at < $3 order by address', [orgId, space.id, since])).filter((k) => !k.definition.drawnIn.shipped && !k.definition.drawnIn.kind);
    if (!kinds.length) return [];
    const ids = kinds.map((k) => k.id);
    const used = new Set(
      (
        await db.query<{ kind_id: string; state: string }>(
          `select kind_id, state from items where kind_id = any($1::text[]) union ${enteredSince('$3', '$1::text[]', '$2')}`,
          [ids, since, orgId],
        )
      ).map((r) => `${r.kind_id}\n${r.state}`),
    );
    const out: Unused[] = [];
    for (const k of kinds) {
      const base = k.definition.binding ? await baseOf(db, k.definition) : undefined;
      const kept = (id: string): boolean => !!base?.states.some((s) => s.id === id && !s.optional);
      for (const s of k.definition.states) {
        if (s.class === 'parked' || kept(s.id) || used.has(`${k.id}\n${s.id}`)) continue;
        out.push({ what: 'stage', name: `${s.text} in ${k.name}`, href: flowHref(space.slug, k.address), kind: k.address, remove: { stage: s.id, kind: k.address } });
      }
    }
    return out;
  },
};
