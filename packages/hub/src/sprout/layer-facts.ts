/**
 * How long each live layer is, who wrote it, and when (VAN-3123): what the
 * Control room says of every layer at once, held by the process until one
 * is saved, so no page reads the layers' words to count them.
 */
import { estateTold, type OrgCards } from '../cards/org.ts';
import type { Db } from '../db/db.ts';
import { shared } from '../shared/held.ts';

export interface LayerFact {
  readonly kind: 'estate' | 'persona' | 'domain' | 'space';
  /** The persona's or the domain's name, or the space's id. */
  readonly name: string;
  readonly version: number;
  /** The characters an agent reads. */
  readonly chars: number;
  readonly by: string | null;
  readonly at: Date;
}

export const layerFacts = (db: Db, orgId: string): Promise<readonly LayerFact[]> =>
  shared(db, orgId, ['layers'], 'layer facts', async () => {
    const rows = await db.query<{ workspace_id: string | null; persona: string | null; domain: string | null; version: number; text: string; cards: OrgCards; by: string | null; at: Date }>("select workspace_id, persona, domain, version, text, cards, author_id as by, created_at as at from sprout_layers where org_id = $1 and state = 'live'", [orgId]);
    return rows.map((r): LayerFact => {
      const kind = r.workspace_id ? 'space' : r.persona ? 'persona' : r.domain ? 'domain' : 'estate';
      return { kind, name: r.workspace_id ?? r.persona ?? r.domain ?? 'estate', version: r.version, chars: (kind === 'estate' ? estateTold(r.cards, r.text) : r.text.trim()).length, by: r.by, at: r.at };
    });
  });
