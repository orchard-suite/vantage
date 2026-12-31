/**
 * What the link index shows about a space's pages (VANW-267): the acronyms
 * they use that no glossary reaching the space defines, and pages of one
 * space that say the same thing. A space of its own person's, and one that
 * opens to few, is never read here: an insight goes to whoever looks after
 * the scope, who may not open it.
 */
import type { Db } from '../db/db.ts';
import { chainOf, scopeTree, termScope, type TermWorkspace } from '../glossary/reach.ts';
import type { TermRow } from '../glossary/store.ts';
import { termKey } from '@vantage/model';
import type { SameText, UndefinedWords } from './detector.ts';

/** Acronyms any reader knows: the web's and the office's, never a team's own. */
const EVERYONE = new Set('AI AM API APIS ASAP CEO CFO CPU CSS CSV CTO DNS FAQ GB GIF GMT GPU HR HTML HTTP HTTPS ID IDS IP ISO IT JPG JSON KB MB OK OS PC PDF PM PNG PR QA RAM README SMS SQL SSH SSL TB TLS TV UI UK URL URLS US USB USD UTC UX VPN XML YAML ZIP'.split(' '));

const OPEN_TEAM = "w.kind = 'team' and w.disabled_at is null and w.level is distinct from 'restricted'";

/** The place on the hub a page is read at, by its document and its file. */
const PAGE = "w.slug || '/' || d.slug || case when t.path is null then '#views.' || t.name else '/' || t.path end";

/** Each space's acronyms that no glossary reaching it defines, the most used first. */
export async function undefinedWords(db: Db, orgId: string): Promise<UndefinedWords[]> {
  const used = await db.query<TermWorkspace & { name: string; word: string; pages: { address: string; title: string }[] }>(
    `select w.id, w.slug, w.name, w.scope, w.program, l.written_as as word, jsonb_agg(distinct jsonb_build_object('address', ${PAGE}, 'title', coalesce(t.title, d.name))) as pages
       from links l join documents d on d.id = l.source_id join workspaces w on w.id = d.workspace_id
       join things t on t.home_id = d.id and t.kind = 'view' and t.name = l.place_id and t.deleted_at is null
      where l.org_id = $1 and l.source_kind = 'document' and l.place_kind = 'page' and l.rel = 'word' and l.written_as ~ '^[A-Z][A-Z0-9]{1,5}$' and ${OPEN_TEAM}
        and not exists (select 1 from decision_registries r where r.org_id = $1 and r.prefix = l.written_as) and not exists (select 1 from key_codes k where k.org_id = $1 and k.code = l.written_as)
      group by w.id, w.slug, w.name, w.scope, w.program, l.written_as order by w.slug, jsonb_array_length(jsonb_agg(distinct d.id || l.place_id)) desc, l.written_as`,
    [orgId],
  );
  const mine = used.filter((r) => !EVERYONE.has(r.word));
  if (!mine.length) return [];
  const terms = await db.query<Pick<TermRow, 'name' | 'term_id' | 'aliases' | 'scope_mode'> & Pick<TermWorkspace, 'slug' | 'scope' | 'program'>>(
    'select t.name, t.term_id, t.aliases, t.scope_mode, w.slug, w.scope, w.program from glossary_terms t join documents d on d.id = t.document_id join workspaces w on w.id = d.workspace_id where t.org_id = $1 and w.disabled_at is null',
    [orgId],
  );
  // The words each scope defines, by any way of writing them.
  const defined = new Map<string, Set<string>>();
  for (const t of terms) {
    const scope = termScope(t.scope_mode, t);
    const words = defined.get(scope) ?? defined.set(scope, new Set()).get(scope)!;
    for (const name of [t.name, t.term_id, ...t.aliases]) words.add(termKey(name));
  }
  const tree = await scopeTree(db, orgId);
  const by = new Map<string, UndefinedWords & { words: UndefinedWords['words'][number][] }>();
  for (const r of mine) {
    if (chainOf(r, tree).some((s) => defined.get(s)?.has(termKey(r.word)))) continue;
    const space = by.get(r.id) ?? by.set(r.id, { workspace: r.slug, name: r.name, scope: r.scope, words: [] }).get(r.id)!;
    space.words.push({ word: r.word, pages: r.pages });
  }
  return [...by.values()];
}

/** Pages of one space whose words are the same, by space. */
export async function sameTexts(db: Db, orgId: string): Promise<SameText[]> {
  const rows = await db.query<{ slug: string; name: string; scope: string | null; pages: { address: string; title: string }[] }>(
    `select w.slug, w.name, w.scope, jsonb_agg(distinct jsonb_build_object('address', ${PAGE}, 'title', coalesce(t.title, d.name))) as pages
       from things t join documents d on d.id = t.home_id join workspaces w on w.id = d.workspace_id
      where t.org_id = $1 and t.kind = 'view' and t.hash is not null and t.deleted_at is null and ${OPEN_TEAM}
      group by w.id, w.slug, w.name, w.scope, t.hash having count(distinct d.id || coalesce(t.path, t.name)) > 1 order by w.slug, min(d.slug || t.name)`,
    [orgId],
  );
  const by = new Map<string, SameText & { groups: SameText['groups'][number][] }>();
  for (const r of rows) (by.get(r.slug) ?? by.set(r.slug, { workspace: r.slug, name: r.name, scope: r.scope, groups: [] }).get(r.slug)!).groups.push(r.pages);
  return [...by.values()];
}
