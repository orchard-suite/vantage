/**
 * The page template of a folder (VAN-3046): a page in the folder, or in one
 * inside it that names none, carries that template's fields, and a new page
 * made there starts from it. The nearest folder up that names one decides.
 */
import { SHIPPED_TEMPLATES, TEMPLATE_REF, type TemplateText } from '@vantage/model';
import type { AppContext } from '../context.ts';
import type { Db } from '../db/db.ts';
import { badRequest } from '../http.ts';
import type { FolderRow } from './folders.ts';
import { spaceTemplates, type Space } from './page-templates.ts';

/** The template each folder's pages take, by the folder's id: its own, or the nearest one up. */
export function folderTemplates(folders: readonly Pick<FolderRow, 'id' | 'parent_id' | 'template'>[]): Map<string, string> {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const out = new Map<string, string>();
  for (const f of folders) {
    const seen = new Set<string>();
    for (let at: typeof f | undefined = f; at && !seen.has(at.id); at = at.parent_id === null ? undefined : byId.get(at.parent_id)) {
      seen.add(at.id);
      if (at.template === null) continue;
      out.set(f.id, at.template);
      break;
    }
  }
  return out;
}

/** The template of the folder a document sits in, by the name the folder gives it. */
export async function folderTemplateRef(db: Db, workspaceId: string, slug: string): Promise<string | undefined> {
  const [row] = await db.query<{ template: string }>(
    `with recursive up as (
       select f.id, f.parent_id, f.template, 1 as n from documents d join folders f on f.id = d.folder_id where d.workspace_id = $1 and d.slug = $2
       union all select f.id, f.parent_id, f.template, up.n + 1 from up join folders f on f.id = up.parent_id where up.n < 64
     ) select template from up where template is not null order by n limit 1`,
    [workspaceId, slug],
  );
  return row?.template;
}

/** A template one space may use, by its name: a shipped one, or a space's own that reaches it. */
export async function templateIn(ctx: AppContext, orgId: string, space: Space, ref: string): Promise<TemplateText | undefined> {
  return Object.hasOwn(SHIPPED_TEMPLATES, ref) ? SHIPPED_TEMPLATES[ref] : (await spaceTemplates(ctx, orgId, space, [ref]))[ref];
}

/** The template a folder is given, by its name, or null for an empty one; refused when no template of the space answers to it. */
export async function folderTemplateNamed(ctx: AppContext, orgId: string, space: Space, ref: string): Promise<string | null> {
  if (ref === '') return null;
  if (!TEMPLATE_REF.test(ref) || !(await templateIn(ctx, orgId, space, ref))) throw badRequest(`no page template ${ref} reaches this space; vantage_outline page-templates lists the ones it may use`);
  return ref;
}
