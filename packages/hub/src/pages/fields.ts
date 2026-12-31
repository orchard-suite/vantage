/**
 * What a page says about itself beside its words, for one reader
 * (VAN-3046): the fields its template and its folder's define, each with
 * its value; when it was last updated, from its versions; and whether it is
 * archived, replaced, or for agents. A person's field names them as the
 * directory does, with their role and who they report to, so a page never
 * copies either. The keeper is read from the page's keeping, and the page's
 * own text holds the rest, so a change here is a version like any other.
 */
import { fieldProblem, fieldsOf, valuesOf, type FieldType, type FieldValue, type PageField } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Principal } from '../auth/principal.ts';
import { whoOf } from '../decisions/write.ts';
import { readerNarrowing } from '../access/narrowing.ts';
import { narrowYaml } from '../access/narrow.ts';
import type { Surface } from '../audit.ts';
import type { AccessibleWorkspace } from '../authz.ts';
import { editDocument, type EditOperation } from '../documents/edit.ts';
import { folderTemplateRef, templateIn } from '../documents/folder-template.ts';
import { loadStored } from '../documents/model.ts';
import { headVersion, type DocumentRow, type VersionRow } from '../documents/repo.ts';
import { dayOf } from '../day.ts';
import { badRequest, conflict, HttpError } from '../http.ts';
import { profileHref } from '../people/profile.ts';
import { labelOf, people, personAt, type HeldPerson } from '../shared/facts.ts';
import { parseAddress } from '../text/address.ts';
import { documentLink, linksFor } from '../text/links.ts';
import { requireDocumentAt } from '../text/things.ts';
import { asideWords, replacementsOf, type Replacement } from './aside.ts';
import { keeperOf } from './read.ts';

/** One value as a reader sees it. */
export interface ShownValue {
  readonly text: string;
  readonly url?: string;
  /** Someone the directory holds. */
  readonly person?: true;
  readonly role?: string;
  readonly manager?: { readonly name: string; readonly url: string };
}

export interface ShownField {
  readonly id: string;
  readonly name: string;
  readonly type: FieldType;
  readonly choices?: readonly string[];
  /** As the page writes it, for the one who edits it. */
  readonly raw: readonly string[];
  readonly values: readonly ShownValue[];
  /** What is wrong with it, as a sentence. */
  readonly wrong?: string;
}

/** One page of a document. */
export interface ShownPage {
  readonly view: string;
  readonly title: string;
  readonly fields: readonly ShownField[];
  readonly updated: { readonly at: string; readonly by: string | null } | null;
}

export interface PageFacts {
  /** The version of the document these are read from. */
  readonly version: string;
  readonly pages: readonly ShownPage[];
  readonly archived: boolean;
  /** The document to read in its place; an empty one where the reader may not open it. */
  readonly replacedBy: Replacement | null;
  readonly agents: boolean;
  readonly mayEdit: boolean;
}

export interface FactsAt {
  readonly workspace: AccessibleWorkspace;
  readonly document: DocumentRow;
}

/** The pages of a version as its text holds them, each with the fields it carries. */
async function carried(ctx: AppContext, orgId: string, at: FactsAt, head: Pick<VersionRow, 'yaml' | 'imports'>): Promise<{ readonly view: string; readonly title: string; readonly fields: readonly PageField[]; readonly values: Readonly<Record<string, FieldValue>> }[]> {
  const views = (loadStored(head.yaml, head.imports).document?.views ?? []).flatMap((v) => (v.kind === 'doc' ? [v] : []));
  if (!views.length) return [];
  const folder = await folderTemplateRef(ctx.db, at.workspace.id, at.document.slug);
  const refs = [...new Set([folder, ...views.map((v) => v.template)].filter((r) => r !== undefined))];
  const templates = new Map(await Promise.all(refs.map(async (r) => [r, await templateIn(ctx, orgId, at.workspace, r)] as const)));
  const of = (ref: string | undefined): readonly PageField[] | undefined => (ref === undefined ? undefined : templates.get(ref)?.fields);
  return views.map((v) => ({ view: v.id, title: v.title ?? v.id, fields: fieldsOf(of(v.template), of(folder)), values: v.fields ?? {} }));
}

/** Everyone the directory places beside these people: each one's role, and who they report to. */
async function placesOf(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<Map<string, { readonly role: string | null; readonly manager: string | null }>> {
  if (!ids.length) return new Map();
  const rows = await ctx.db.query<{ id: string; role: string | null; manager: string | null }>(
    'select x.id, r.role, m.manager_id as manager from unnest($2::text[]) as x(id) left join person_roles r on r.org_id = $1 and r.user_id = x.id left join person_managers m on m.org_id = $1 and m.user_id = x.id',
    [orgId, ids],
  );
  return new Map(rows.map((r) => [r.id, r]));
}

const nameOf = (x: HeldPerson): string => x.displayName?.trim() || labelOf(x);

/** People as a field shows them, by id. */
async function shownPeople(ctx: AppContext, orgId: string, ids: readonly string[]): Promise<Map<string, ShownValue>> {
  const all = await people(ctx.db, orgId);
  const found = [...new Set(ids)].flatMap((id) => all.byId.get(id) ?? []);
  const places = await placesOf(ctx, orgId, found.map((x) => x.id));
  return new Map(
    await Promise.all(
      found.map(async (x): Promise<[string, ShownValue]> => {
        const place = places.get(x.id);
        const boss = place?.manager ? all.byId.get(place.manager) : undefined;
        return [x.id, {
          text: nameOf(x),
          url: await profileHref(ctx, orgId, x.id),
          person: true,
          ...(place?.role ? { role: place.role } : {}),
          ...(boss && !boss.disabled ? { manager: { name: nameOf(boss), url: await profileHref(ctx, orgId, boss.id) } } : {}),
        }];
      }),
    ),
  );
}

/** What a link names, for its reader: a web address as it is, a key or a document by its title; what they may not open stays as written. */
async function shownLinks(ctx: AppContext, p: Principal, at: FactsAt, raw: readonly string[]): Promise<Map<string, ShownValue>> {
  const asked = [...new Set(raw)];
  const keys = await linksFor(ctx, p, asked, undefined, at.workspace.id);
  return new Map(
    await Promise.all(
      asked.map(async (v): Promise<[string, ShownValue]> => {
        if (/^https?:\/\//i.test(v)) return [v, { text: v.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, ''), url: v }];
        const key = keys.get(v);
        if (key) return [v, { text: `${v} (${key.title})`, url: key.url }];
        if (!/^[^\s/]+\/[^\s/]+$/.test(v)) return [v, { text: v }];
        try {
          const a = parseAddress(v);
          if (a.kind !== 'document') return [v, { text: v }];
          const { ws, doc } = await requireDocumentAt(ctx, p, a, 'viewer');
          return [v, { text: doc.name, url: documentLink(ctx, ws.slug, doc.slug) }];
        } catch (err) {
          if (err instanceof HttpError) return [v, { text: v }];
          throw err;
        }
      }),
    ),
  );
}

/** What a document's pages say about themselves, for one reader. */
export async function pageFacts(ctx: AppContext, p: Principal, at: FactsAt): Promise<PageFacts> {
  const { workspace, document } = at;
  const head = await headVersion(ctx.db, document);
  if (!head) throw badRequest(`${workspace.slug}/${document.slug} has no saved version yet`);
  const yaml = narrowYaml(await readerNarrowing(ctx.db, p, document), head.yaml);
  const [pages, updates, by, all, keeper] = await Promise.all([
    carried(ctx, p.orgId, at, { yaml, imports: head.imports }),
    ctx.db.query<{ view_id: string; at: Date; user_id: string | null }>('select view_id, at, user_id from page_updates where document_id = $1', [document.id]),
    document.replaced_by_id ? replacementsOf(ctx, p, [document.id]) : undefined,
    people(ctx.db, p.orgId),
    keeperOf(ctx.db, document.id),
  ]);
  const each = pages.flatMap((page) => page.fields.map((f) => ({ f, raw: valuesOf(page.values[f.id]) })));
  const person = (raw: string): string | undefined => personAt(all, raw)?.id;
  const [shown, links] = await Promise.all([
    shownPeople(ctx, p.orgId, each.flatMap(({ f, raw }) => (f.type === 'person' ? raw.flatMap((r) => person(r) ?? []) : f.type === 'owner' && keeper ? [keeper] : []))),
    shownLinks(ctx, p, at, each.flatMap(({ f, raw }) => (f.type === 'link' ? raw : []))),
  ]);
  const values = (f: PageField, raw: readonly string[]): ShownValue[] => {
    if (f.type === 'owner') return keeper ? [shown.get(keeper) ?? { text: 'someone' }] : [];
    if (f.type === 'person') return raw.map((r) => shown.get(person(r) ?? '') ?? { text: r });
    return raw.map((r) => (f.type === 'link' ? links.get(r) : undefined) ?? { text: r });
  };
  const last = new Map(updates.map((u) => [u.view_id, u]));
  const who = (id: string | null): string | null => (id && all.byId.has(id) ? nameOf(all.byId.get(id)!) : null);
  return {
    version: head.id,
    pages: pages.map((page) => {
      const u = last.get(page.view);
      return {
        view: page.view,
        title: page.title,
        fields: page.fields.map((f) => {
          const raw = f.type === 'owner' ? [] : valuesOf(page.values[f.id]);
          const wrong = fieldProblem(f, page.values[f.id]);
          return { id: f.id, name: f.name, type: f.type, ...(f.choices ? { choices: f.choices } : {}), raw, values: values(f, raw), ...(wrong ? { wrong: `${f.name} ${wrong}` } : {}) };
        }),
        updated: u ? { at: u.at.toISOString(), by: who(u.user_id) } : null,
      };
    }),
    archived: document.archived,
    replacedBy: by?.get(document.id) ?? null,
    agents: document.for_agents,
    mayEdit: workspace.role === 'author',
  };
}

/** The same as text, for a document's outline: a line for where it stands, and one for each page that carries a field or was updated. */
export function pageFactLines(address: string, f: PageFacts): string[] {
  const person = (v: ShownValue): string => `${v.text}${v.role || v.manager ? ` (${[v.role, v.manager ? `reports to ${v.manager.name}` : undefined].filter(Boolean).join(', ')})` : ''}`;
  const aside = asideWords(f, f.replacedBy ?? undefined);
  const pages = f.pages.flatMap((p) => {
    const said = p.fields.map((x) => `${x.id}: ${x.values.map(person).join(', ') || 'empty'}`);
    const last = p.updated ? `updated ${dayOf(p.updated.at)}${p.updated.by ? ` by ${p.updated.by}` : ''}` : undefined;
    return said.length || last ? [`page ${p.view}: ${[...said, last].filter(Boolean).join('; ')}`] : [];
  });
  const change = f.mayEdit && f.pages.some((p) => p.fields.length) ? [`set a field with vantage_patch { address: ${address}, op: set, path: views.<page>.fields.<field>, value } (guide#page-fields)`] : [];
  return [...(aside ? [`${address} is ${aside}`] : []), ...pages, ...change];
}

export interface FactsChange {
  /** The page the fields are of, by its view's id. */
  readonly view?: string | undefined;
  /** A value for each field to set; null takes it away. */
  readonly fields?: Readonly<Record<string, FieldValue | null>> | undefined;
  readonly archived?: boolean | undefined;
  /** `space/document`; null when nothing took its place. */
  readonly replacedBy?: string | null | undefined;
  readonly agents?: boolean | undefined;
}

const said = (c: FactsChange, names: readonly string[]): string => {
  if (typeof c.replacedBy === 'string') return `Replaced by ${c.replacedBy}`;
  if (c.archived !== undefined) return c.archived ? 'Archived' : 'Back in use';
  if (c.agents !== undefined) return c.agents ? 'For agents only' : 'For everyone who reads the space';
  return `Set ${names.join(', ')}`;
};

/** Writes what a page says about itself, as one version of its document. */
export async function setPageFacts(ctx: AppContext, p: Principal, at: FactsAt, change: FactsChange, surface: Surface): Promise<PageFacts> {
  const { workspace, document } = at;
  const head = await headVersion(ctx.db, document);
  if (!head) throw badRequest(`${workspace.slug}/${document.slug} has no saved version yet`);
  const text = loadStored(head.yaml, head.imports).document;
  const operations: EditOperation[] = [];
  const names: string[] = [];
  const asked = Object.entries(change.fields ?? {});
  if (asked.length) {
    const pages = await carried(ctx, p.orgId, at, head);
    const page = change.view === undefined ? pages[0] : pages.find((v) => v.view === change.view);
    if (!page) throw badRequest(`${workspace.slug}/${document.slug} has no page ${change.view ?? ''}; its pages: ${pages.map((v) => v.view).join(', ') || 'none'}`);
    const next: Record<string, FieldValue> = { ...page.values };
    for (const [id, value] of asked) {
      const field = page.fields.find((f) => f.id === id);
      const empty = value === null || !valuesOf(value).length;
      if (!field && !empty) throw badRequest(`${page.title} has no field ${id}. Its fields: ${page.fields.map((f) => f.id).join(', ') || 'none; its template or its folder defines them'}`);
      if (field && !empty) {
        const wrong = fieldProblem(field, value);
        if (wrong) throw badRequest(`${field.name} ${wrong}`);
      }
      names.push(field?.name ?? id);
      if (empty) delete next[id];
      else next[id] = value;
    }
    if (Object.keys(next).length) operations.push({ op: 'set', path: ['views', page.view, 'fields'], value: next });
    else if (Object.keys(page.values).length) operations.push({ op: 'remove', path: ['views', page.view, 'fields'] });
  }
  const key = (name: 'archived' | 'replaced_by' | 'for', value: unknown): void => {
    if (value !== undefined) operations.push({ op: 'set', path: [name], value });
    else if (text?.[name] !== undefined) operations.push({ op: 'remove', path: [name] });
  };
  if (change.replacedBy !== undefined) key('replaced_by', change.replacedBy ?? undefined);
  // Back in use means nothing took its place either.
  if (change.archived !== undefined) {
    key('archived', change.archived || undefined);
    if (!change.archived && change.replacedBy === undefined) key('replaced_by', undefined);
  }
  if (change.agents !== undefined) key('for', change.agents ? 'agents' : undefined);
  if (operations.length) {
    const r = await editDocument(ctx, { orgId: p.orgId, workspaceId: workspace.id, document, operations, message: said(change, names), expectedVersionId: head.id, authorUserId: p.userId, writer: p, who: whoOf(p), surface });
    if (r.status === 'conflict') throw conflict('the page changed while this was saved; read it again, then set it');
  }
  const { ws, doc } = await requireDocumentAt(ctx, p, { workspace: workspace.slug, document: document.slug }, 'viewer');
  return pageFacts(ctx, p, { workspace: ws, document: doc });
}
