/**
 * The questions a person had to answer because no help page did (VAN-3155
 * point 6), for the help-gap insight: a request of a type that answers from
 * the help pages, which the triage job read and gave no answer to, or whose
 * asker said the answer was not it, and which a person then answered in
 * words that send no help page. One the job never read says nothing of the
 * pages, so it is left out, and so is one from before the space turned
 * answers on. Questions in near the same words are one gap.
 */
import type { Db } from '../db/db.ts';
import { inService } from '../in-service.ts';
import { NOT_SOLVED } from '../tracking/hub-questions.ts';

/** One thing the help pages of a space do not answer, by the questions that asked it, oldest first. */
export interface HelpGap {
  readonly workspaceId: string;
  readonly workspace: string;
  readonly scope: string | null;
  /** The document the space names as its help pages, by address; none when it names none. */
  readonly help: string | null;
  readonly asked: readonly { readonly key: string; readonly title: string }[];
}

/** How far back a question counts. */
const DAYS = 90;
/** The share of their telling words two questions share when they ask one thing. */
const ALIKE = 0.5;

const alike = (a: readonly string[], b: readonly string[]): boolean => {
  const both = a.filter((w) => b.includes(w)).length;
  return both > 0 && both / new Set([...a, ...b]).size >= ALIKE;
};

/** SQL: an event in which a person, and not one who asked, tells the asker something. */
const PERSON_SAID = `e.actor_kind in ('person', 'token') and e.agent_id is null and e.actor_id <> i.asker_id and not i.askers ? e.actor_id
  and ((e.type = 'noted' and e.data ->> 'audience' = 'public') or (e.type = 'moved' and e.data ->> 'class' = 'done' and coalesce(e.data ->> 'note', '') <> '')
    or (e.type = 'note-audience' and e.data ? 'sent' and not e.data ? 'helped'))`;

export async function helpGaps(db: Db, orgId: string, now: Date): Promise<HelpGap[]> {
  const rows = await db.query<{ workspace_id: string; slug: string; scope: string | null; help: string | null; key: string; title: string; stems: string[] }>(
    `select i.workspace_id, w.slug, coalesce(i.scope, w.scope) as scope, d.slug as help, i.key, i.title, tsvector_to_array(to_tsvector('english', i.title)) as stems
       from items i join item_kinds k on k.id = i.kind_id and k.root = 'request' join workspaces w on w.id = i.workspace_id left join documents d on d.id = w.settings ->> 'help'
      where i.org_id = $1 and i.created_at > $2 and i.asker_id is not null and w.kind <> 'personal' and ${inService('i.workspace_id')}
        and i.created_at > (select min(v.created_at) from versions v where v.document_id = k.document_id and v.yaml ~ 'answers:\\s*true')
        and exists (select 1 from jsonb_array_elements(k.definition -> 'types') t where t ->> 'name' = i.labels ->> 'type' and (t ->> 'answers')::boolean)
        and exists (select 1 from item_events e join jsonb_array_elements(k.definition -> 'states') s on s ->> 'id' = e.data ->> 'from' and s ? 'job' where e.item_id = i.id and e.type = 'moved' and e.agent_id is not null and e.actor_kind <> 'system')
        and (not exists (select 1 from item_events e where e.item_id = i.id and e.type = 'noted' and e.data ? 'answer')
          or exists (select 1 from item_events q join item_events a on a.item_id = q.item_id and a.type = 'answered' and a.data ->> 'asked' = q.data ->> 'id' where q.item_id = i.id and q.type = 'asked' and q.data ? 'helped' and a.data ->> 'answer' = $3))
        and exists (select 1 from item_events e where e.item_id = i.id and ${PERSON_SAID})
        and not exists (select 1 from item_events e where e.item_id = i.id and ${PERSON_SAID} and d.slug is not null and coalesce(e.data ->> 'text', e.data ->> 'note') like '%/' || w.slug || '/' || d.slug || '%')
      order by i.created_at, i.key`,
    [orgId, new Date(now.getTime() - DAYS * 86_400_000), NOT_SOLVED],
  );
  const out: (HelpGap & { readonly stems: readonly string[]; readonly asked: { key: string; title: string }[] })[] = [];
  for (const r of rows) {
    const same = out.find((g) => g.workspaceId === r.workspace_id && alike(g.stems, r.stems));
    if (same) same.asked.push({ key: r.key, title: r.title });
    else out.push({ workspaceId: r.workspace_id, workspace: r.slug, scope: r.scope, help: r.help && `${r.slug}/${r.help}`, asked: [{ key: r.key, title: r.title }], stems: r.stems });
  }
  return out.map(({ stems: _, ...g }) => g);
}
