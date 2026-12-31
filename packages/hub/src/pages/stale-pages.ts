/**
 * The pages whose keepers owe them a read (VAN-3047), as the detectors
 * read them: each page that is out of date, who keeps it, and why. A page
 * in a person's own space, or in a space nobody may write now, files no
 * work. One whose item someone already answered for the same reasons waits
 * for a new one.
 */
import { dayOf } from '../day.ts';
import type { Db } from '../db/db.ts';
import { inService } from '../in-service.ts';
import { fingerprint } from '../insights/detector.ts';
import { OWN_SPACE, OWNER, STALE_NOW, type Reason } from './kept.ts';
import { STALE_PAGE } from './read.ts';

export interface StalePage {
  readonly id: string;
  /** `<space>/<document>`. */
  readonly address: string;
  readonly title: string;
  readonly scope: string | null;
  readonly workspaceId: string;
  /** Its space opens only to its own people, so its item stays there too. */
  readonly apart: boolean;
  readonly owner: string;
  /** Whether the owner's agents may propose the change. */
  readonly agents: boolean;
  readonly reasons: readonly Reason[];
  /** The day its window ran out, when it did. */
  readonly ranOut: string | null;
  /** When it first went out of date. */
  readonly since: string;
}

/** What makes a stale page the finding it is: new reasons make a new one. */
export const stalePageFacts = (x: Pick<StalePage, 'reasons' | 'ranOut'>): Record<string, string> => ({
  changed: x.reasons.map((r) => [r.kind, r.what, ...(r.now ? [r.now] : []), ...(r.commits?.length ? [r.commits.at(-1)!.sha.slice(0, 12)] : [])].join(' ')).join('; ') || 'nothing',
  ...(x.ranOut ? { 'window ended': x.ranOut } : {}),
});

/** What a page's item is about, the same each time. */
export const pageSubject = (documentId: string): string => `x/${documentId}`;

/** Each page out of date now that nobody has answered, the longest first. */
export async function stalePages(db: Db, orgId: string, now = new Date()): Promise<StalePage[]> {
  const rows = await db.query<{ id: string; slug: string; space: string; title: string; scope: string | null; workspace_id: string; apart: boolean; owner: string | null; agents: boolean; reasons: Reason[]; due_at: Date | null; since: Date; settled: string[] | null }>(
    `select d.id, d.slug, d.name as title, w.slug as space, w.scope, w.id as workspace_id, w.level is not distinct from 'restricted' as apart, ${OWNER} as owner, k.agents, k.reasons, k.due_at, least(k.stale_since, k.due_at) as since,
            (select array_agg(i.labels ->> 'fingerprint') from items i join item_kinds t on t.id = i.kind_id
              where i.org_id = $1 and t.root = 'insight' and i.labels ->> 'detector' = '${STALE_PAGE}' and i.labels ->> 'subject' = 'x/' || d.id
                and (i.class = 'done' or (i.class = 'parked' and not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'moved' and e.actor_kind = 'system' and e.data ->> 'to' = i.state)))) as settled
       from page_keep k join documents d on d.id = k.document_id join workspaces w on w.id = d.workspace_id
      where k.org_id = $1 and ${STALE_NOW} and ${inService('w.id')} and not ${OWN_SPACE} and not w.read_only
        and not exists (select 1 from workspace_mirrors m where m.workspace_id = w.id and m.live)
      order by since, d.id`,
    [orgId],
  );
  const out: StalePage[] = [];
  for (const r of rows) {
    if (!r.owner) continue;
    const page: StalePage = {
      id: r.id,
      address: `${r.space}/${r.slug}`,
      title: r.title,
      scope: r.scope,
      workspaceId: r.workspace_id,
      apart: r.apart,
      owner: r.owner,
      agents: r.agents,
      reasons: r.reasons,
      ranOut: r.due_at && r.due_at <= now ? dayOf(r.due_at) : null,
      since: r.since.toISOString(),
    };
    if (r.settled?.includes(await fingerprint(STALE_PAGE, { subject: pageSubject(r.id), facts: stalePageFacts(page) }))) continue;
    out.push(page);
  }
  return out;
}
